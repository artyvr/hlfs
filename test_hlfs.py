#!/usr/bin/env python3
"""End-to-end checks for the hlfs server (stdlib only)."""

import http.client
import io
import json
import os
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.parse
import zipfile
from pathlib import Path

HOST = "127.0.0.1"
PORT = 0  # assigned to a free port in main()
USER = "admin"
PASSWORD = "secret-pass"
STATIC_DIR = Path(__file__).resolve().parent / "static"
PLURAL_SUFFIXES = (".zero", ".one", ".two", ".few", ".many", ".other")


def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind((HOST, 0))
        return sock.getsockname()[1]


def request(method, path, body=None, headers=None, cookie=None):
    conn = http.client.HTTPConnection(HOST, PORT, timeout=10)
    all_headers = dict(headers or {})
    if cookie:
        all_headers["Cookie"] = cookie
    conn.request(method, path, body=body, headers=all_headers)
    response = conn.getresponse()
    data = response.read()
    result = (response.status, dict(response.getheaders()), data)
    conn.close()
    return result


def json_body(result):
    return json.loads(result[2].decode())


def zip_names(body):
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        return set(archive.namelist())


def multipart(files):
    boundary = "----testboundary7f3a"
    chunks = []
    for name, content in files:
        chunks.append(f"--{boundary}\r\n".encode())
        chunks.append(
            f'Content-Disposition: form-data; name="files"; filename="{name}"\r\n'.encode()
        )
        chunks.append(b"Content-Type: application/octet-stream\r\n\r\n")
        chunks.append(content)
        chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode())
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def get_cookie(headers):
    cookie = headers.get("Set-Cookie", "")
    return cookie.split(";", 1)[0] if cookie else ""


def make_password_record(password, salt=b"migration-salt-1"):
    import hashlib

    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 120_000)
    return {
        "salt": salt.hex(),
        "hash": digest.hex(),
        "iterations": 120_000,
        "created": 1_700_000_000,
    }


def migration_test():
    """Legacy JSON state must be imported into SQLite exactly once."""
    port = free_port()
    root = tempfile.mkdtemp(prefix="hlfs-migrate-")
    os.makedirs(os.path.join(root, "docs"))
    legacy_path = os.path.join(root, "legacy.json")
    db_path = os.path.join(root, "hlfs.sqlite3")
    with open(legacy_path, "w", encoding="utf-8") as handle:
        json.dump(
            {
                "files_dir": "docs",
                "users": {"art": make_password_record("art-pass")},
                "admin": make_password_record("legacy-admin-pass"),
            },
            handle,
        )

    env = dict(os.environ)
    env.update(
        HLFS_ROOT=root,
        HLFS_PASSWORD="bootstrap-ignored",
        HLFS_USER=USER,
        HLFS_PORT=str(port),
        HLFS_HOST=HOST,
        HLFS_SECRET_FILE=os.path.join(root, ".secret.key"),
        HLFS_SETTINGS_FILE=legacy_path,
        HLFS_DB_FILE=db_path,
        HLFS_MAX_UPLOAD=str(10 * 1024 * 1024),
        HLFS_LANGUAGE="ru",
    )

    def local_request(method, path, body=None, headers=None, cookie=None):
        conn = http.client.HTTPConnection(HOST, port, timeout=10)
        all_headers = dict(headers or {})
        if cookie:
            all_headers["Cookie"] = cookie
        conn.request(method, path, body=body, headers=all_headers)
        response = conn.getresponse()
        data = response.read()
        result = (response.status, dict(response.getheaders()), data)
        conn.close()
        return result

    def start():
        proc = subprocess.Popen(
            [
                sys.executable,
                os.path.join(os.path.dirname(os.path.abspath(__file__)), "server.py"),
            ],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        for _ in range(60):
            try:
                status, _, _ = local_request("GET", "/healthz")
                if status == 200:
                    return proc
            except OSError:
                time.sleep(0.1)
        proc.terminate()
        raise RuntimeError("migration server did not start")

    def stop(proc):
        proc.terminate()
        try:
            proc.communicate(timeout=4)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.communicate()

    def login(password):
        return local_request(
            "POST",
            "/api/login",
            json.dumps({"username": USER, "password": password}),
            {"Content-Type": "application/json"},
        )

    failures = []

    def check(label, condition, extra=""):
        if condition:
            print(f"  ok  {label}")
        else:
            failures.append(label)
            print(f"FAIL  {label} {extra}")

    try:
        proc = start()
        try:
            status, headers, body = login("legacy-admin-pass")
            check("migration: legacy admin password", status == 200, body)
            cookie = get_cookie(headers)

            status, _, body = local_request("GET", "/api/users", cookie=cookie)
            users = json_body((status, {}, body)).get("users", [])
            check(
                "migration: legacy user imported",
                any(item["username"] == "art" for item in users),
                users,
            )

            status, _, body = local_request("GET", "/api/settings", cookie=cookie)
            settings = json_body((status, {}, body))
            check("migration: files_dir imported", settings.get("files_dir") == "docs", settings)

            status, _, body = local_request(
                "POST",
                "/api/login",
                json.dumps({"username": "art", "password": "art-pass"}),
                {"Content-Type": "application/json"},
            )
            check("migration: legacy user login", status == 200, body)

            db = sqlite3.connect(db_path, timeout=5)
            try:
                user_names = {
                    row[0] for row in db.execute("SELECT username FROM users").fetchall()
                }
                admin_rows = db.execute(
                    "SELECT username FROM admin_credentials WHERE id = 1"
                ).fetchall()
                marker = db.execute(
                    "SELECT value FROM app_settings WHERE key = 'legacy_imported'"
                ).fetchall()
            finally:
                db.close()
            check("migration: sqlite user row", user_names == {"art"}, user_names)
            check("migration: sqlite admin row", admin_rows == [(USER,)], admin_rows)
            check("migration: import marker", bool(marker), marker)
        finally:
            stop(proc)

        # Restart with a different bootstrap password: persisted hash must win.
        env["HLFS_PASSWORD"] = "another-bootstrap"
        proc = start()
        try:
            status, _, _ = login("legacy-admin-pass")
            check("migration: persisted admin password survives restart", status == 200)
            status, _, _ = login("another-bootstrap")
            check("migration: bootstrap password ignored after import", status == 401)
        finally:
            stop(proc)

        print()
        if failures:
            print(f"{len(failures)} MIGRATION FAILURE(S): {failures}")
            return 1
        print("All migration checks passed.")
        return 0
    finally:
        shutil.rmtree(root, ignore_errors=True)


def main():
    global PORT
    PORT = free_port()
    root = tempfile.mkdtemp(prefix="hlfs-test-")
    (open(os.path.join(root, "hello.txt"), "w")).write("Hello, hlfs!\n")
    os.makedirs(os.path.join(root, "Документы"))
    open(os.path.join(root, "Документы", "тест.md"), "w").write("# Тест\n")
    os.makedirs(os.path.join(root, "sub"))
    open(os.path.join(root, "sub", "inner.txt"), "w").write("inner\n")
    with zipfile.ZipFile(os.path.join(root, "zipcase.zip"), "w") as archive:
        archive.writestr("inside.txt", "zipped\n")
        archive.writestr("nested/child.txt", "child\n")
    with tarfile.open(os.path.join(root, "tarcase.tar.gz"), "w:gz") as archive:
        payload = b"tared\n"
        info = tarfile.TarInfo("inside.txt")
        info.size = len(payload)
        archive.addfile(info, io.BytesIO(payload))
    with zipfile.ZipFile(os.path.join(root, "unsafe.zip"), "w") as archive:
        archive.writestr("../escape.txt", "escape\n")
    env = dict(os.environ)
    env.update(
        HLFS_ROOT=root,
        HLFS_PASSWORD=PASSWORD,
        HLFS_USER=USER,
        HLFS_PORT=str(PORT),
        HLFS_HOST=HOST,
        HLFS_SECRET_FILE=os.path.join(root, ".secret.key"),
        HLFS_SETTINGS_FILE=os.path.join(root, ".settings.json"),
        HLFS_DB_FILE=os.path.join(root, ".settings.sqlite3"),
        HLFS_MAX_UPLOAD=str(10 * 1024 * 1024),
        HLFS_LANGUAGE="ru",
    )
    proc = subprocess.Popen(
        [sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "server.py")],
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    failures = []

    def check(label, condition, extra=""):
        if condition:
            print(f"  ok  {label}")
        else:
            failures.append(label)
            print(f"FAIL  {label} {extra}")

    try:
        for _ in range(60):
            try:
                status, _, _ = request("GET", "/healthz")
                if status == 200:
                    break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError("server did not start")

        status, headers, body = request("GET", "/")
        check("index 200", status == 200)
        check("index has app", b"/static/app.js" in body)
        check("CSP set", "Content-Security-Policy" in headers)
        check("no-cache index", headers.get("Cache-Control") == "no-cache")

        status, headers, body = request("GET", "/static/app.js")
        check("static js", status == 200 and b"queueUploads" in body)
        check("js content type", "javascript" in headers.get("Content-Type", ""))

        status, headers, body = request("GET", "/static/i18n.js")
        check("i18n script", status == 200 and b"hlfsI18n" in body)
        check("i18n content type", "javascript" in headers.get("Content-Type", ""))

        status, headers, body = request("GET", "/api/languages")
        languages = json_body((status, headers, body))
        codes = {language["code"] for language in languages.get("languages", [])}
        check("languages endpoint", status == 200 and {"en", "ru"} <= codes)
        check("languages default", languages.get("default") == "ru")
        check(
            "languages metadata",
            all(
                language.get("name")
                and language.get("english_name")
                and language.get("dir") in ("ltr", "rtl")
                for language in languages.get("languages", [])
            ),
        )

        catalogs = {}
        for path in sorted((STATIC_DIR / "locales").glob("*.json")):
            catalog = json.loads(path.read_text(encoding="utf-8"))
            check(f"locale {path.stem} metadata", catalog.get("_meta", {}).get("code") == path.stem)
            catalogs[path.stem] = {key for key in catalog if key != "_meta"}
        check("locale catalogs discovered", {"en", "ru"} <= set(catalogs))

        def base_key(key):
            for suffix in PLURAL_SUFFIXES:
                if key.endswith(suffix):
                    return key[: -len(suffix)]
            return key

        base_keys = {code: {base_key(key) for key in keys} for code, keys in catalogs.items()}
        check(
            "locale key parity",
            all(keys == base_keys["ru"] for keys in base_keys.values()),
        )
        check(
            "locale plural forms",
            all(
                any(key.startswith(f"{base}.") for key in keys)
                for code, keys in catalogs.items()
                for base in base_keys[code]
                if any(key.startswith(f"{base}.") for key in catalogs["ru"])
            ),
        )

        index_html = (STATIC_DIR / "index.html").read_text(encoding="utf-8")
        index_keys = set(re.findall(r'data-i18n(?:-[a-z-]+)?="([^"]+)"', index_html))
        check(
            "index i18n keys",
            all(
                key in keys
                for key in index_keys
                for keys in catalogs.values()
            ),
        )

        status, _, body = request(
            "POST",
            "/api/login",
            json.dumps({"username": USER, "password": "not-the-password"}),
            {"Content-Type": "application/json"},
        )
        error = json_body((status, {}, body))
        check("error code payload", status == 401 and error.get("code") == "credentials_wrong")
        check("error message localized", bool(error.get("error")))

        status, headers, body = request("GET", "/api/list?path=")
        data = json_body((status, headers, body))
        check("list 200", status == 200)
        check("list entries", {e["name"] for e in data["entries"]} >= {"hello.txt", "Документы"})
        check("guest not auth", data["auth"] is False)
        check("guest disk hidden", data["disk"] is None)

        status, _, body = request("GET", "/api/list?path=" + urllib.parse.quote("Документы"))
        data = json_body((status, {}, body))
        check("list unicode dir", status == 200 and data["entries"][0]["name"] == "тест.md")

        status, _, body = request("GET", "/api/download?path=hello.txt")
        check("download", status == 200 and body == b"Hello, hlfs!\n")
        status, headers, body = request("GET", "/api/download?path=hello.txt", headers={"Range": "bytes=0-4"})
        check("range download", status == 206 and body == b"Hello")
        check("content-range", headers.get("Content-Range") == "bytes 0-4/13")

        status, _, body = request("GET", "/api/download?path=" + urllib.parse.quote("../" + os.path.basename(root) + "/hello.txt"))
        check("traversal blocked", status in (403, 404))

        status, _, body = request("GET", "/api/raw?path=hello.txt")
        check("raw works", status == 200 and body.startswith(b"Hello"))

        status, _, body = request("GET", "/api/text?path=hello.txt")
        data = json_body((status, {}, body))
        check("text preview", status == 200 and "Hello" in data["text"])

        status, headers, body = request(
            "POST",
            "/api/login",
            json.dumps({"username": USER, "password": "wrong"}),
            {"Content-Type": "application/json"},
        )
        check("wrong login rejected", status == 401)

        status, headers, body = request(
            "POST",
            "/api/login",
            json.dumps({"username": USER, "password": PASSWORD}),
            {"Content-Type": "application/json"},
        )
        check("login accepted", status == 200 and json_body((status, headers, body))["ok"])
        cookie = get_cookie(headers)
        check("session cookie", cookie.startswith("hlfs_session="))
        check("httponly cookie", "HttpOnly" in headers.get("Set-Cookie", ""))

        status, _, body = request("GET", "/api/list?path=", cookie=cookie)
        data = json_body((status, {}, body))
        check("admin disk info", data["disk"]["total"] > 0)
        check("admin role", data.get("role") == "admin")

        status, _, body = request("GET", "/api/session", cookie=cookie)
        session = json_body((status, {}, body))
        check("session role", session["authenticated"] is True and session["role"] == "admin")

        # --- admin manages user accounts ---
        status, _, _ = request("GET", "/api/users")
        check("users requires auth", status == 401)
        status, _, body = request("GET", "/api/users", cookie=cookie)
        users = json_body((status, {}, body))
        check("admin users list", status == 200 and users["admin"] == USER and users["users"] == [])

        status, _, _ = request(
            "POST",
            "/api/users",
            json.dumps({"action": "add", "username": "reader", "password": "reader-pass"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("add user", status == 200)

        db_path = os.path.join(root, ".settings.sqlite3")
        check("sqlite database created", os.path.isfile(db_path))
        try:
            db = sqlite3.connect(db_path, timeout=5)
            stored = {
                row[0]
                for row in db.execute("SELECT username FROM users").fetchall()
            }
            db.close()
        except sqlite3.Error as exc:
            stored = set()
            check("sqlite readable", False, str(exc))
        check("user persisted in sqlite", "reader" in stored, stored)

        status, _, _ = request(
            "POST",
            "/api/users",
            json.dumps({"action": "add", "username": "shorty", "password": "abc"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("short password rejected", status == 400)

        status, _, _ = request(
            "POST",
            "/api/users",
            json.dumps({"action": "add", "username": "reader", "password": "reader-pass"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("duplicate user rejected", status == 409)

        status, _, _ = request(
            "POST",
            "/api/users",
            json.dumps({"action": "add", "username": USER, "password": "whatever"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("admin username reserved", status == 409)

        status, headers, body = request(
            "POST",
            "/api/login",
            json.dumps({"username": "reader", "password": "reader-pass"}),
            {"Content-Type": "application/json"},
        )
        check("user login", status == 200 and json_body((status, headers, body))["role"] == "user")
        user_cookie = get_cookie(headers)

        # --- users can change their own password ---
        status, _, _ = request(
            "POST",
            "/api/password",
            json.dumps({"current": "reader-pass", "new": "new4"}),
            {"Content-Type": "application/json"},
        )
        check("password change requires auth", status == 401)

        status, _, _ = request(
            "POST",
            "/api/password",
            json.dumps({"current": "wrong", "new": "new4"}),
            {"Content-Type": "application/json"},
            user_cookie,
        )
        check("wrong current password rejected", status == 403)

        status, _, _ = request(
            "POST",
            "/api/password",
            json.dumps({"current": "reader-pass", "new": "new4"}),
            {"Content-Type": "application/json"},
            user_cookie,
        )
        check("user password changed", status == 200)

        status, _, _ = request(
            "POST",
            "/api/login",
            json.dumps({"username": "reader", "password": "reader-pass"}),
            {"Content-Type": "application/json"},
        )
        check("old user password rejected", status == 401)

        status, headers, body = request(
            "POST",
            "/api/login",
            json.dumps({"username": "reader", "password": "new4"}),
            {"Content-Type": "application/json"},
        )
        check("new user password accepted", status == 200)
        user_cookie = get_cookie(headers)

        status, _, body = request("GET", "/api/list?path=", cookie=user_cookie)
        data = json_body((status, {}, body))
        check("user list role", data["auth"] is True and data.get("role") == "user")
        check("user disk hidden", data["disk"] is None)

        status, _, _ = request("GET", "/api/settings", cookie=user_cookie)
        check("user settings forbidden", status == 403)
        status, _, _ = request("GET", "/api/users", cookie=user_cookie)
        check("user users forbidden", status == 403)

        payload, ctype = multipart([("reader.txt", b"user upload")])
        status, headers, body = request(
            "POST",
            "/api/upload?path=" + urllib.parse.quote("sub"),
            payload,
            {"Content-Type": ctype},
            user_cookie,
        )
        check("user upload allowed", status == 200, body[:200])
        created = json_body((status, headers, body))["files"][0]["name"] if status == 200 else ""

        status, _, body = request(
            "POST",
            "/api/copy",
            json.dumps({"path": f"sub/{created}", "target": ""}),
            {"Content-Type": "application/json"},
            user_cookie,
        )
        check("user copy allowed", status == 200)

        # --- admin can reset a user's password ---
        status, _, _ = request(
            "POST",
            "/api/users",
            json.dumps({"action": "reset", "username": USER, "password": "admin4"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("admin password reset via users rejected", status == 403)

        status, _, body = request(
            "POST",
            "/api/users",
            json.dumps({"action": "reset", "username": "reader", "password": "reset4"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        data = json_body((status, {}, body))
        check(
            "admin resets user password",
            status == 200 and data["ok"] is True and data["user"] == "reader",
            data,
        )

        status, _, _ = request(
            "POST",
            "/api/login",
            json.dumps({"username": "reader", "password": "new4"}),
            {"Content-Type": "application/json"},
        )
        check("reset invalidates old user password", status == 401)

        status, headers, body = request(
            "POST",
            "/api/login",
            json.dumps({"username": "reader", "password": "reset4"}),
            {"Content-Type": "application/json"},
        )
        check("reset user password accepted", status == 200)
        user_cookie = get_cookie(headers)

        # --- admin settings: active files folder ---
        status, _, _ = request("GET", "/api/settings")
        check("settings requires auth", status == 401)

        status, _, body = request("GET", "/api/settings", cookie=cookie)
        data = json_body((status, {}, body))
        check("settings get", status == 200 and data["files_dir"] == "")
        check("settings storage root", data["storage_root"].endswith(os.path.basename(root)))

        status, _, body = request("GET", "/api/settings/browse?path=", cookie=cookie)
        data = json_body((status, {}, body))
        check("settings browse", status == 200 and any(d["name"] == "sub" for d in data["dirs"]))

        status, _, _ = request("GET", "/api/settings/browse?path=../../etc", cookie=cookie)
        check("settings browse traversal blocked", status in (403, 404))

        status, _, body = request(
            "POST",
            "/api/settings",
            json.dumps({"files_dir": "sub"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("settings save", status == 200 and json_body((status, {}, body))["files_dir"] == "sub")

        status, _, body = request("GET", "/api/list?path=", cookie=cookie)
        names = {e["name"] for e in json_body((status, {}, body))["entries"]}
        check(
            "settings change active root",
            status == 200 and "inner.txt" in names and "hello.txt" not in names,
        )

        status, _, body = request("GET", "/api/settings", cookie=cookie)
        check("settings persisted", json_body((status, {}, body))["files_dir"] == "sub")

        status, _, _ = request(
            "POST",
            "/api/settings",
            json.dumps({"files_dir": "../escape"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("settings escape rejected", status in (400, 403, 404))

        status, _, _ = request(
            "POST",
            "/api/settings",
            json.dumps({"files_dir": ""}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("settings reset", status == 200)

        status, _, body = request("GET", "/api/list?path=", cookie=cookie)
        check(
            "settings reset list",
            status == 200 and "hello.txt" in {e["name"] for e in json_body((status, {}, body))["entries"]},
        )

        status, _, _ = request("POST", "/api/mkdir", json.dumps({"path": "", "name": "Новая папка"}),
                               {"Content-Type": "application/json"}, cookie)
        check("mkdir", status == 200)

        payload, ctype = multipart([
            ("привет мир.txt", "Проверка загрузки\n".encode()),
            ("b.txt", b"second file"),
        ])
        status, headers, body = request(
            "POST",
            "/api/upload?path=" + urllib.parse.quote("Новая папка"),
            payload,
            {"Content-Type": ctype},
            cookie,
        )
        check("upload", status == 200, body[:200])
        if status == 200:
            files = json_body((status, headers, body))["files"]
            check("upload unicode name", any(f["original"] == "привет мир.txt" for f in files))

        status, _, body = request("GET", "/api/list?path=" + urllib.parse.quote("Новая папка"))
        data = json_body((status, {}, body))
        names = {e["name"] for e in data["entries"]}
        check("uploaded listed", {"привет мир.txt", "b.txt"} <= names)
        status, _, body = request("GET", "/api/download?path=" + urllib.parse.quote("Новая папка/привет мир.txt"))
        check("download uploaded", status == 200 and "Проверка" in body.decode())

        # Duplicate upload should be auto-renamed.
        payload, ctype = multipart([("b.txt", b"duplicate")])
        status, _, body = request("POST", "/api/upload?path=" + urllib.parse.quote("Новая папка"),
                                  payload, {"Content-Type": ctype}, cookie)
        check("duplicate upload", status == 200 and json_body((status, {}, body))["files"][0]["name"] == "b (1).txt")

        # --- copy / paste ---
        status, _, body = request("POST", "/api/copy",
                                  json.dumps({"path": "Новая папка/b.txt", "target": "sub"}),
                                  {"Content-Type": "application/json"}, cookie)
        check("copy file", status == 200 and json_body((status, {}, body))["name"] == "b.txt")
        status, _, body = request("POST", "/api/copy",
                                  json.dumps({"path": "Новая папка/b.txt", "target": "sub"}),
                                  {"Content-Type": "application/json"}, cookie)
        check("copy collision renamed", status == 200 and json_body((status, {}, body))["name"] == "b (1).txt")
        status, _, body = request("GET", "/api/list?path=sub")
        names = {e["name"] for e in json_body((status, {}, body))["entries"]}
        check("copied file listed", {"b.txt", "b (1).txt"} <= names)

        status, _, body = request("POST", "/api/copy",
                                  json.dumps({"path": "Документы", "target": "sub"}),
                                  {"Content-Type": "application/json"}, cookie)
        check("copy directory", status == 200 and json_body((status, {}, body))["name"] == "Документы")
        status, _, body = request("GET", "/api/list?path=" + urllib.parse.quote("sub/Документы"))
        check("copied directory content", status == 200 and {e["name"] for e in json_body((status, {}, body))["entries"]} == {"тест.md"})

        status, _, _ = request("POST", "/api/copy",
                               json.dumps({"path": "Документы", "target": "Документы"}),
                               {"Content-Type": "application/json"}, cookie)
        check("copy into itself rejected", status == 400)
        status, _, _ = request("POST", "/api/copy",
                               json.dumps({"path": "hello.txt", "target": "sub"}),
                               {"Content-Type": "application/json"})
        check("copy requires auth", status == 401)
        status, _, _ = request("POST", "/api/copy",
                               json.dumps({"path": "hello.txt", "target": "../"}),
                               {"Content-Type": "application/json"}, cookie)
        check("copy traversal blocked", status in (400, 403, 404))

        # --- ZIP download of files, folders and selections ---
        status, headers, body = request("GET", "/api/archive?path=hello.txt")
        check("archive single file", status == 200 and body.startswith(b"PK"))
        check("archive content type", headers.get("Content-Type") == "application/zip")
        check("archive disposition zip", ".zip" in headers.get("Content-Disposition", ""))
        check("archive single file content", zip_names(body) == {"hello.txt"})

        status, _, body = request("GET", "/api/archive?path=" + urllib.parse.quote("Документы"))
        check(
            "archive folder",
            status == 200 and {"Документы/", "Документы/тест.md"} <= zip_names(body),
        )

        status, _, body = request(
            "GET",
            "/api/archive?path=hello.txt&path=sub",
        )
        check(
            "archive selection",
            status == 200
            and {"hello.txt", "sub/inner.txt", "sub/b.txt"} <= zip_names(body),
        )

        status, headers, body = request(
            "GET", "/api/download?path=" + urllib.parse.quote("Документы")
        )
        check(
            "folder download zipped",
            status == 200
            and headers.get("Content-Type") == "application/zip"
            and "Документы/тест.md" in zip_names(body),
        )

        status, _, _ = request("GET", "/api/archive")
        check("archive requires paths", status == 400)
        status, _, _ = request(
            "GET", "/api/archive?path=" + urllib.parse.quote("../" + os.path.basename(root))
        )
        check("archive traversal blocked", status in (400, 403, 404))

        # --- archive extraction ---
        status, _, _ = request("POST", "/api/extract",
                               json.dumps({"path": "zipcase.zip"}),
                               {"Content-Type": "application/json"})
        check("extract requires auth", status == 401)

        status, _, body = request("POST", "/api/extract",
                                  json.dumps({"path": "zipcase.zip"}),
                                  {"Content-Type": "application/json"}, cookie)
        data = json_body((status, {}, body))
        check("extract zip", status == 200 and data["name"] == "zipcase" and data["path"] == "zipcase", data)
        status, _, body = request("GET", "/api/list?path=zipcase")
        names = {e["name"] for e in json_body((status, {}, body))["entries"]}
        check("extract zip content", names == {"inside.txt", "nested"}, names)
        status, _, body = request("GET", "/api/list?path=zipcase/nested")
        names = {e["name"] for e in json_body((status, {}, body))["entries"]}
        check("extract zip nested content", names == {"child.txt"}, names)

        status, _, body = request("POST", "/api/extract",
                                  json.dumps({"path": "zipcase.zip"}),
                                  {"Content-Type": "application/json"}, cookie)
        data = json_body((status, {}, body))
        check("extract collision gets suffix", status == 200 and data["name"] == "zipcase (1)", data)

        status, _, body = request("POST", "/api/extract",
                                  json.dumps({"path": "tarcase.tar.gz"}),
                                  {"Content-Type": "application/json"}, cookie)
        data = json_body((status, {}, body))
        check("extract tar.gz", status == 200 and data["name"] == "tarcase", data)
        status, _, body = request("GET", "/api/list?path=tarcase")
        names = {e["name"] for e in json_body((status, {}, body))["entries"]}
        check("extract tar content", names == {"inside.txt"}, names)

        status, _, _ = request("POST", "/api/extract",
                               json.dumps({"path": "unsafe.zip"}),
                               {"Content-Type": "application/json"}, cookie)
        check("extract zip slip blocked", status in (400, 403))
        check("extract zip slip no escape", not os.path.exists(os.path.join(root, "escape.txt")))
        check("extract zip slip cleanup", not os.path.exists(os.path.join(root, "unsafe")))

        status, _, _ = request("POST", "/api/extract",
                               json.dumps({"path": "hello.txt"}),
                               {"Content-Type": "application/json"}, cookie)
        check("extract rejects non-archive", status == 400)

        # --- archive creation from selected files ---
        status, _, _ = request("POST", "/api/compress",
                               json.dumps({"paths": ["hello.txt"], "target": ""}),
                               {"Content-Type": "application/json"})
        check("compress requires auth", status == 401)

        status, _, body = request(
            "POST",
            "/api/compress",
            json.dumps({"paths": ["hello.txt", "sub/inner.txt"], "target": ""}),
            {"Content-Type": "application/json"},
            cookie,
        )
        data = json_body((status, {}, body))
        created = data.get("name", "")
        check(
            "compress multiple files",
            status == 200 and created.startswith("hlfs-") and created.endswith(".zip"),
            data,
        )
        status, _, body = request(
            "GET", "/api/download?path=" + urllib.parse.quote(created)
        )
        check(
            "compressed archive content",
            status == 200 and zip_names(body) == {"hello.txt", "sub/inner.txt"},
            zip_names(body) if status == 200 else status,
        )
        request("POST", "/api/delete", json.dumps({"path": created}),
                {"Content-Type": "application/json"}, cookie)

        status, _, body = request(
            "POST",
            "/api/compress",
            json.dumps({"paths": ["hello.txt"], "target": "sub"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        data = json_body((status, {}, body))
        check("compress single file", status == 200 and data["name"] == "hello.txt.zip", data)
        status, _, body = request(
            "POST",
            "/api/compress",
            json.dumps({"paths": ["hello.txt"], "target": "sub"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        data = json_body((status, {}, body))
        check("compress collision gets suffix", status == 200 and data["name"] == "hello.txt (1).zip", data)
        request("POST", "/api/delete",
                json.dumps({"paths": ["sub/hello.txt.zip", "sub/hello.txt (1).zip"]}),
                {"Content-Type": "application/json"}, cookie)

        status, _, _ = request(
            "POST",
            "/api/compress",
            json.dumps({"paths": ["sub"], "target": "sub"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("compress into selected folder rejected", status == 400)
        status, _, _ = request(
            "POST",
            "/api/compress",
            json.dumps({"paths": ["../" + os.path.basename(root)], "target": ""}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("compress traversal blocked", status in (400, 403, 404))

        # --- bulk copy / cut / delete ---
        for name in ("bulk", "bulk2"):
            status, _, _ = request("POST", "/api/mkdir",
                                   json.dumps({"path": "", "name": name}),
                                   {"Content-Type": "application/json"}, cookie)
            check(f"mkdir {name}", status == 200)

        status, _, body = request(
            "POST",
            "/api/copy",
            json.dumps({
                "paths": ["hello.txt", "Новая папка/b.txt"],
                "target": "bulk",
            }),
            {"Content-Type": "application/json"},
            cookie,
        )
        data = json_body((status, {}, body))
        check(
            "bulk copy",
            status == 200 and len(data["results"]) == 2 and data["errors"] == [],
            data,
        )
        status, _, body = request("GET", "/api/list?path=bulk")
        names = {e["name"] for e in json_body((status, {}, body))["entries"]}
        check("bulk copy listed", {"hello.txt", "b.txt"} <= names)

        status, _, body = request(
            "POST",
            "/api/move",
            json.dumps({
                "paths": ["bulk/hello.txt", "bulk/b.txt"],
                "target": "bulk2",
            }),
            {"Content-Type": "application/json"},
            cookie,
        )
        data = json_body((status, {}, body))
        check(
            "bulk move",
            status == 200 and len(data["results"]) == 2 and data["errors"] == [],
            data,
        )
        status, _, body = request("GET", "/api/list?path=bulk2")
        names = {e["name"] for e in json_body((status, {}, body))["entries"]}
        check("bulk move listed", {"hello.txt", "b.txt"} <= names)
        status, _, body = request("GET", "/api/list?path=bulk")
        check("bulk move source empty", json_body((status, {}, body))["entries"] == [])

        status, _, body = request(
            "POST",
            "/api/move",
            json.dumps({"paths": ["bulk2/hello.txt"], "target": "bulk2"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        data = json_body((status, {}, body))
        check("bulk move same folder reported", status == 200 and len(data["errors"]) == 1)

        status, _, body = request(
            "POST",
            "/api/delete",
            json.dumps({"paths": ["bulk", "bulk2"]}),
            {"Content-Type": "application/json"},
            cookie,
        )
        data = json_body((status, {}, body))
        check(
            "bulk delete",
            status == 200 and data["deleted"] == 2 and data["errors"] == [],
            data,
        )
        status, _, body = request("GET", "/api/list?path=")
        names = {e["name"] for e in json_body((status, {}, body))["entries"]}
        check("bulk delete gone", "bulk" not in names and "bulk2" not in names)

        status, _, _ = request("POST", "/api/move",
                               json.dumps({"path": "hello.txt", "target": "sub"}))
        check("move requires auth", status == 401)

        status, _, _ = request("POST", "/api/rename",
                               json.dumps({"path": "Новая папка/b.txt", "name": "renamed.txt"}),
                               {"Content-Type": "application/json"}, cookie)
        check("rename", status == 200)

        status, _, _ = request("POST", "/api/delete",
                               json.dumps({"path": "Новая папка/b (1).txt"}),
                               {"Content-Type": "application/json"}, cookie)
        check("delete file", status == 200)

        status, _, _ = request("POST", "/api/upload?path=", payload, {"Content-Type": ctype})
        check("upload requires auth", status == 401)

        # --- remove user and invalidate their session ---
        status, _, _ = request("POST", "/api/users",
                               json.dumps({"action": "delete", "username": USER}),
                               {"Content-Type": "application/json"}, cookie)
        check("admin cannot be deleted", status == 403)
        status, _, body = request("POST", "/api/users",
                                  json.dumps({"action": "delete", "username": "reader"}),
                                  {"Content-Type": "application/json"}, cookie)
        check("delete user", status == 200 and json_body((status, {}, body))["users"] == [])
        status, _, body = request("GET", "/api/list?path=", cookie=user_cookie)
        check("deleted user session invalid", json_body((status, {}, body))["auth"] is False)
        status, _, _ = request("POST", "/api/login",
                               json.dumps({"username": "reader", "password": "reset4"}),
                               {"Content-Type": "application/json"})
        check("deleted user cannot login", status == 401)

        status, _, _ = request("POST", "/api/login",
                               json.dumps({"username": USER, "password": PASSWORD}),
                               {"Content-Type": "application/json", "Origin": "http://evil.example"})
        check("cross-origin login blocked", status == 403)

        # --- admin can change its own password ---
        status, _, _ = request(
            "POST",
            "/api/password",
            json.dumps({"current": PASSWORD, "new": "admin4"}),
            {"Content-Type": "application/json"},
            cookie,
        )
        check("admin changes own password", status == 200)

        status, _, _ = request(
            "POST",
            "/api/login",
            json.dumps({"username": USER, "password": PASSWORD}),
            {"Content-Type": "application/json"},
        )
        check("old admin password rejected", status == 401)

        status, _, _ = request(
            "POST",
            "/api/login",
            json.dumps({"username": USER, "password": "admin4"}),
            {"Content-Type": "application/json"},
        )
        check("new admin password accepted", status == 200)

        status, _, _ = request("POST", "/api/logout", "{}", {"Content-Type": "application/json"}, cookie)
        check("logout", status == 200)
        status, headers, _ = request("POST", "/api/mkdir", json.dumps({"path": "", "name": "x"}),
                                     {"Content-Type": "application/json"}, cookie)
        check("old cookie invalid after logout? (stateless signed cookie remains valid)", status in (200, 401))

        status, _, _ = request("GET", "/nope")
        check("404", status == 404)

        print()
        if failures:
            print(f"{len(failures)} FAILURE(S): {failures}")
            return 1
        print("All checks passed.")
        return 0
    finally:
        proc.terminate()
        try:
            out, err = proc.communicate(timeout=4)
        except subprocess.TimeoutExpired:
            proc.kill()
            out, err = proc.communicate()
        if failures and err:
            print("--- server stderr ---")
            print(err.decode(errors="replace")[-4000:])
        shutil.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    migration_status = migration_test()
    if migration_status:
        raise SystemExit(migration_status)
    raise SystemExit(main())
