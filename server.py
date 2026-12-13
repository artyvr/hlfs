#!/usr/bin/env python3
"""
hlfs — a tiny, dependency-free HTTP file server with a modern dark UI.

Anonymous visitors can browse and download.
Authenticated users can upload files and manage the file tree.
Administrators can additionally change settings and manage user accounts.

Configuration is read from environment variables (see README.md).
"""

from __future__ import annotations

import base64
import bz2
import gzip
import hashlib
import hmac
import json
import lzma
import mimetypes
import os
import re
import secrets
import shutil
import signal
import sqlite3
import stat
import sys
import tarfile
import tempfile
import threading
import time
import traceback
import urllib.parse
import zipfile
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent
STATIC_DIR = APP_DIR / "static"
LOCALES_DIR = STATIC_DIR / "locales"

BASE_ROOT = Path(os.environ.get("HLFS_ROOT", "/srv/files")).resolve()
ROOT = BASE_ROOT
LEGACY_SETTINGS_FILE = Path(
    os.environ.get("HLFS_SETTINGS_FILE", "/var/lib/hlfs/settings.json")
)
DB_FILE = Path(
    os.environ.get("HLFS_DB_FILE") or LEGACY_SETTINGS_FILE.with_suffix(".sqlite3")
)
HOST = os.environ.get("HLFS_HOST", "0.0.0.0")
PORT = int(os.environ.get("HLFS_PORT", "8080"))
USERNAME = os.environ.get("HLFS_USER", "admin")
DEFAULT_ADMIN_PASSWORD = "admin"
PASSWORD = os.environ.get("HLFS_PASSWORD") or DEFAULT_ADMIN_PASSWORD
SESSION_DAYS = max(1, int(os.environ.get("HLFS_SESSION_DAYS", "7")))
MAX_UPLOAD = int(os.environ.get("HLFS_MAX_UPLOAD", str(2 * 1024 * 1024 * 1024)))
SHOW_HIDDEN = os.environ.get("HLFS_SHOW_HIDDEN", "0") == "1"
SITE_NAME = os.environ.get("HLFS_SITE_NAME", "hlfs")
SECRET_FILE = Path(os.environ.get("HLFS_SECRET_FILE", "/var/lib/hlfs/secret.key"))
COOKIE_NAME = "hlfs_session"
PBKDF2_ITERATIONS = 240_000
USERNAME_RE = re.compile(r"^[A-Za-z0-9._-]{2,32}$")

# Interface language fallback for visitors whose browser language is not
# available, and the language of messages rendered by the server (API errors).
DEFAULT_LANGUAGE = "ru"
LANGUAGE = (os.environ.get("HLFS_LANGUAGE") or DEFAULT_LANGUAGE).strip().lower()

TEXT_PREVIEW_LIMIT = 512 * 1024
CHUNK = 1024 * 1024
MAX_ARCHIVE_ITEMS = 1000
ARCHIVE_MEMORY_LIMIT = 64 * 1024 * 1024

EXTRACT_SUFFIXES = (
    (".tar.gz", "tar"),
    (".tar.bz2", "tar"),
    (".tar.xz", "tar"),
    (".tgz", "tar"),
    (".tbz2", "tar"),
    (".txz", "tar"),
    (".tar", "tar"),
    (".zip", "zip"),
    (".gz", "gzip"),
    (".bz2", "bzip2"),
    (".xz", "xz"),
)
MAX_EXTRACT_FILES = 10000
MAX_EXTRACT_BYTES = 8 * 1024 * 1024 * 1024

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/avif", ".avif")
mimetypes.add_type("text/markdown", ".md")
mimetypes.add_type("application/json", ".json")


# --------------------------------------------------------------------------- #
# Interface languages
# --------------------------------------------------------------------------- #

def load_locale(code: str) -> dict:
    """Read one locale catalog from static/locales; {} when it is unusable."""
    if not re.fullmatch(r"[a-z0-9_-]+", code or ""):
        return {}
    try:
        data = json.loads((LOCALES_DIR / f"{code}.json").read_text("utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def locale_strings(code: str) -> dict[str, str]:
    return {
        key: value
        for key, value in load_locale(code).items()
        if isinstance(value, str) and key != "_meta"
    }


def available_languages() -> list[dict[str, str]]:
    """Locales shipped in static/locales, described by their _meta block."""
    try:
        files = sorted(LOCALES_DIR.glob("*.json"))
    except OSError:
        return []
    languages: list[dict[str, str]] = []
    seen: set[str] = set()
    for file in files:
        meta = load_locale(file.stem).get("_meta")
        if not isinstance(meta, dict):
            continue
        code = str(meta.get("code") or file.stem)
        if code != file.stem or code in seen:
            continue
        seen.add(code)
        name = str(meta.get("name") or code)
        languages.append(
            {
                "code": code,
                "name": name,
                "english_name": str(meta.get("english_name") or name),
                "dir": "rtl" if meta.get("dir") == "rtl" else "ltr",
            }
        )
    preferred = (
        LANGUAGE
        if any(language["code"] == LANGUAGE for language in languages)
        else DEFAULT_LANGUAGE
    )
    languages.sort(
        key=lambda language: (
            language["code"] != preferred,
            language["name"].casefold(),
        )
    )
    return languages


def default_language() -> str:
    codes = {language["code"] for language in available_languages()}
    if LANGUAGE in codes:
        return LANGUAGE
    if DEFAULT_LANGUAGE in codes:
        return DEFAULT_LANGUAGE
    return next(iter(sorted(codes)), DEFAULT_LANGUAGE)


FALLBACK_STRINGS = locale_strings(DEFAULT_LANGUAGE) or locale_strings("en")
LANGUAGE_STRINGS = locale_strings(LANGUAGE) or FALLBACK_STRINGS


def localized(key: str, params: dict | None = None) -> str:
    template = LANGUAGE_STRINGS.get(key) or FALLBACK_STRINGS.get(key) or key
    if not params:
        return template
    try:
        return template.format(**params)
    except (KeyError, IndexError, ValueError):
        return template


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #

class ApiError(Exception):
    """API failure with a stable, translatable error code.

    ``code`` maps to ``errors.<code>`` in the locale catalogs. ``message`` is
    the server-side rendering for API clients that do not localize errors; the
    bundled UI translates the code itself.
    """

    def __init__(self, status: int, code: str, **params: object):
        self.status = status
        self.code = code
        self.params = params
        self.message = localized(f"errors.{code}", params)
        super().__init__(self.message)

    def payload(self) -> dict:
        """JSON body returned to API clients: message, code and parameters."""
        body: dict = {"error": self.message, "code": self.code}
        if self.params:
            body["params"] = self.params
        return body


def load_secret() -> bytes:
    try:
        data = SECRET_FILE.read_bytes()
        if len(data) >= 32:
            return data
    except FileNotFoundError:
        pass
    SECRET_FILE.parent.mkdir(parents=True, exist_ok=True)
    data = secrets.token_bytes(48)
    SECRET_FILE.write_bytes(data)
    try:
        os.chmod(SECRET_FILE, 0o600)
    except OSError:
        pass
    return data


SECRET = load_secret()


def clean_parts(rel: str) -> list[str]:
    rel = (rel or "").replace("\\", "/").strip("/")
    parts = [p for p in rel.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        raise ApiError(403, "invalid_path")
    if any("\x00" in p for p in parts):
        raise ApiError(400, "invalid_path")
    return parts


def resolve_read(rel: str) -> Path:
    """Resolve a path for reading. Symlinks may not escape the storage root."""
    parts = clean_parts(rel)
    path = ROOT.joinpath(*parts)
    try:
        real = path.resolve()
    except OSError:
        raise ApiError(404, "file_not_found")
    if real != ROOT and ROOT not in real.parents:
        raise ApiError(403, "invalid_path")
    return real


def resolve_entry(rel: str, must_exist: bool = True) -> Path:
    """Lexical path for mutating operations; protects against symlinked parents."""
    parts = clean_parts(rel)
    path = ROOT.joinpath(*parts)
    if path != ROOT:
        try:
            parent = path.parent.resolve(strict=True)
        except (OSError, FileNotFoundError):
            raise ApiError(404, "path_not_found")
        if parent != ROOT and ROOT not in parent.parents:
            raise ApiError(403, "invalid_path")
    if must_exist and not path.exists() and not path.is_symlink():
        raise ApiError(404, "path_not_found")
    return path


def rel_of(path: Path) -> str:
    try:
        return path.relative_to(ROOT).as_posix()
    except ValueError:
        return ""


# --------------------------------------------------------------------------- #
# SQLite persistence
# --------------------------------------------------------------------------- #

SCHEMA_VERSION = 1

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS app_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    username      TEXT PRIMARY KEY,
    salt          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    iterations    INTEGER NOT NULL,
    created       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_credentials (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    username      TEXT NOT NULL,
    salt          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    iterations    INTEGER NOT NULL,
    created       INTEGER NOT NULL
);
"""

_db_local = threading.local()


def database() -> sqlite3.Connection:
    """Return a connection bound to the current thread."""
    connection = getattr(_db_local, "connection", None)
    if connection is None:
        connection = sqlite3.connect(DB_FILE, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA busy_timeout = 10000")
        connection.execute("PRAGMA synchronous = NORMAL")
        connection.execute("PRAGMA foreign_keys = ON")
        _db_local.connection = connection
    return connection


def get_setting(key: str, default: str = "") -> str:
    row = database().execute(
        "SELECT value FROM app_settings WHERE key = ?", (key,)
    ).fetchone()
    return row["value"] if row else default


def set_setting(key: str, value: str) -> None:
    connection = database()
    with connection:
        connection.execute(
            "INSERT INTO app_settings(key, value) VALUES(?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )


def read_legacy_settings() -> dict:
    try:
        value = json.loads(LEGACY_SETTINGS_FILE.read_text("utf-8"))
    except (OSError, ValueError, UnicodeDecodeError):
        return {}
    return value if isinstance(value, dict) else {}


def record_from_row(row: sqlite3.Row | None) -> dict | None:
    if row is None:
        return None
    return {
        "salt": row["salt"],
        "hash": row["password_hash"],
        "iterations": row["iterations"],
        "created": row["created"],
    }


def valid_record(value: object) -> dict | None:
    """Validate a password record coming from JSON or SQLite."""
    if isinstance(value, sqlite3.Row):
        value = record_from_row(value)
    if not isinstance(value, dict):
        return None
    try:
        salt = value["salt"]
        digest = value["hash"]
        iterations = int(value["iterations"])
        if not isinstance(salt, str) or not isinstance(digest, str):
            return None
        bytes.fromhex(salt)
        bytes.fromhex(digest)
    except (KeyError, TypeError, ValueError):
        return None
    if not 10_000 <= iterations <= 2_000_000:
        return None
    try:
        created = int(value.get("created", 0))
    except (TypeError, ValueError):
        created = 0
    return {"salt": salt, "hash": digest, "iterations": iterations, "created": created}


def insert_user(
    username: str,
    record: dict,
    replace: bool = False,
    connection: sqlite3.Connection | None = None,
) -> None:
    sql = (
        ("INSERT OR REPLACE INTO" if replace else "INSERT INTO")
        + " users(username, salt, password_hash, iterations, created) "
        "VALUES(?, ?, ?, ?, ?)"
    )
    params = (
        username,
        record["salt"],
        record["hash"],
        record["iterations"],
        record["created"],
    )
    if connection is None:
        connection = database()
        with connection:
            connection.execute(sql, params)
    else:
        connection.execute(sql, params)


def save_admin_record(
    username: str,
    record: dict,
    connection: sqlite3.Connection | None = None,
) -> None:
    sql = (
        "INSERT INTO admin_credentials(id, username, salt, password_hash, "
        "iterations, created) VALUES(1, ?, ?, ?, ?, ?) "
        "ON CONFLICT(id) DO UPDATE SET username = excluded.username, "
        "salt = excluded.salt, password_hash = excluded.password_hash, "
        "iterations = excluded.iterations, created = excluded.created"
    )
    params = (
        username,
        record["salt"],
        record["hash"],
        record["iterations"],
        record["created"],
    )
    if connection is None:
        connection = database()
        with connection:
            connection.execute(sql, params)
    else:
        connection.execute(sql, params)


def import_legacy_settings(connection: sqlite3.Connection) -> None:
    """One-time import of the old JSON state into SQLite."""
    row = connection.execute(
        "SELECT value FROM app_settings WHERE key = 'legacy_imported'"
    ).fetchone()
    if row:
        return

    data = read_legacy_settings()
    with connection:
        files_dir = data.get("files_dir")
        if isinstance(files_dir, str):
            connection.execute(
                "INSERT INTO app_settings(key, value) VALUES('files_dir', ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (files_dir,),
            )
        raw_users = data.get("users")
        if isinstance(raw_users, dict):
            for username, value in raw_users.items():
                if not isinstance(username, str) or not USERNAME_RE.fullmatch(username):
                    continue
                if username == USERNAME:
                    continue
                record = valid_record(value)
                if record:
                    insert_user(username, record, replace=True, connection=connection)
        admin_record = valid_record(data.get("admin"))
        if admin_record:
            save_admin_record(USERNAME, admin_record, connection=connection)
        connection.execute(
            "INSERT OR REPLACE INTO app_settings(key, value) VALUES('legacy_imported', ?)",
            (str(LEGACY_SETTINGS_FILE),),
        )


def initialize_database() -> None:
    DB_FILE.parent.mkdir(parents=True, exist_ok=True)
    if not DB_FILE.exists():
        os.close(os.open(DB_FILE, os.O_CREAT | os.O_WRONLY, 0o600))
    try:
        os.chmod(DB_FILE, 0o600)
    except OSError:
        pass
    connection = sqlite3.connect(DB_FILE, timeout=10)
    try:
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA journal_mode = WAL")
        connection.execute("PRAGMA synchronous = NORMAL")
        connection.executescript(SCHEMA_SQL)
        version = connection.execute(
            "SELECT value FROM app_settings WHERE key = 'schema_version'"
        ).fetchone()
        if version is None or version["value"] != str(SCHEMA_VERSION):
            with connection:
                connection.execute(
                    "INSERT OR REPLACE INTO app_settings(key, value) "
                    "VALUES('schema_version', ?)",
                    (str(SCHEMA_VERSION),),
                )
        import_legacy_settings(connection)
    finally:
        connection.close()

    if get_admin_record() is None:
        if PASSWORD == DEFAULT_ADMIN_PASSWORD:
            sys.stderr.write(
                "hlfs is using the default admin password; change it after login.\n"
            )
        save_admin_record(USERNAME, hash_password(PASSWORD))


# --------------------------------------------------------------------------- #
# Users
# --------------------------------------------------------------------------- #


def validate_username(raw: object) -> str:
    if not isinstance(raw, str):
        raise ApiError(400, "bad_username")
    username = raw.strip()
    if not USERNAME_RE.fullmatch(username):
        raise ApiError(400, "username_rules")
    if username == USERNAME:
        raise ApiError(409, "username_admin")
    return username


MIN_PASSWORD_LENGTH = 4


def validate_password(raw: object) -> str:
    if not isinstance(raw, str) or len(raw) < MIN_PASSWORD_LENGTH:
        raise ApiError(400, "password_short", min=MIN_PASSWORD_LENGTH)
    if len(raw) > 200:
        raise ApiError(400, "password_long")
    return raw


def hash_password(password: str, salt_hex: str | None = None) -> dict:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS
    )
    return {
        "salt": salt.hex(),
        "hash": digest.hex(),
        "iterations": PBKDF2_ITERATIONS,
        "created": int(time.time()),
    }


def verify_password(password: str, record: dict) -> bool:
    try:
        salt = bytes.fromhex(record["salt"])
        expected = bytes.fromhex(record["hash"])
        iterations = int(record["iterations"])
    except (KeyError, TypeError, ValueError):
        return False
    actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(actual.hex(), expected.hex())


def get_user_record(username: str | None) -> dict | None:
    if not username:
        return None
    row = database().execute(
        "SELECT salt, password_hash, iterations, created FROM users WHERE username = ?",
        (username,),
    ).fetchone()
    return record_from_row(row)


def list_users() -> list[dict]:
    rows = database().execute(
        "SELECT username, created FROM users ORDER BY username COLLATE NOCASE"
    ).fetchall()
    return [{"username": row["username"], "created": row["created"]} for row in rows]


def create_user(username: str, password: str) -> None:
    try:
        insert_user(username, hash_password(password))
    except sqlite3.IntegrityError:
        raise ApiError(409, "user_exists")


def delete_user(username: str) -> None:
    with database() as connection:
        cursor = connection.execute("DELETE FROM users WHERE username = ?", (username,))
    if cursor.rowcount == 0:
        raise ApiError(404, "user_not_found")


def reset_user_password(username: str, password: str) -> None:
    record = hash_password(password)
    with database() as connection:
        cursor = connection.execute(
            "UPDATE users SET salt = ?, password_hash = ?, iterations = ?, created = ? "
            "WHERE username = ?",
            (
                record["salt"],
                record["hash"],
                record["iterations"],
                record["created"],
                username,
            ),
        )
    if cursor.rowcount == 0:
        raise ApiError(404, "user_not_found")


def get_admin_record() -> dict | None:
    row = database().execute(
        "SELECT salt, password_hash, iterations, created "
        "FROM admin_credentials WHERE id = 1"
    ).fetchone()
    return record_from_row(row)


def set_admin_password(password: str) -> None:
    save_admin_record(USERNAME, hash_password(password))


def role_for_user(username: str | None) -> str | None:
    if not username:
        return None
    if username == USERNAME:
        return "admin"
    return "user" if get_user_record(username) else None


initialize_database()


def active_files_dir() -> str:
    try:
        rel = ROOT.relative_to(BASE_ROOT).as_posix()
    except ValueError:
        return ""
    return "" if rel == "." else rel


def resolve_storage_dir(rel: str) -> Path:
    """Resolve a folder relative to the storage root, keeping it inside it."""
    parts = clean_parts(rel)
    candidate = BASE_ROOT.joinpath(*parts)
    try:
        real = candidate.resolve()
    except OSError:
        raise ApiError(404, "folder_not_found")
    if real != BASE_ROOT and BASE_ROOT not in real.parents:
        raise ApiError(403, "invalid_path")
    if not real.is_dir():
        raise ApiError(404, "folder_not_found")
    return real


def set_files_dir(rel: str) -> str:
    """Change the active files folder and persist the choice."""
    global ROOT
    real = resolve_storage_dir(rel)
    if not os.access(real, os.R_OK | os.X_OK):
        raise ApiError(403, "folder_forbidden")
    relative = "" if real == BASE_ROOT else real.relative_to(BASE_ROOT).as_posix()
    set_setting("files_dir", relative)
    ROOT = real
    return relative


def init_settings() -> None:
    global ROOT
    saved = get_setting("files_dir", "")
    if not isinstance(saved, str):
        ROOT = BASE_ROOT
        return
    try:
        real = resolve_storage_dir(saved)
    except ApiError:
        ROOT = BASE_ROOT
        return
    ROOT = real if os.access(real, os.R_OK | os.X_OK) else BASE_ROOT


init_settings()


def validate_name(raw: object) -> str:
    if not isinstance(raw, str):
        raise ApiError(400, "bad_name")
    name = raw.strip()
    if not name or name in (".", ".."):
        raise ApiError(400, "name_required")
    if "/" in name or "\\" in name or "\x00" in name:
        raise ApiError(400, "name_slash")
    if len(name.encode("utf-8")) > 255:
        raise ApiError(400, "name_long")
    return name


def unique_path(path: Path) -> Path:
    if not path.exists():
        return path
    stem, suffix = path.stem, path.suffix
    if path.name.startswith(".") and path.name.count(".") == 1:
        stem, suffix = path.name, ""
    for i in range(1, 10000):
        candidate = path.with_name(f"{stem} ({i}){suffix}")
        if not candidate.exists():
            return candidate
    raise ApiError(409, "name_collision")


def archive_kind(name: str) -> tuple[str, str] | None:
    """Return (kind, name without archive suffix) for supported archives."""
    lower = name.lower()
    for suffix, kind in EXTRACT_SUFFIXES:
        if lower.endswith(suffix) and len(name) > len(suffix):
            return kind, name[: -len(suffix)]
    return None


def safe_extract_target(dest: Path, name: str) -> Path | None:
    """Map an archive member name to a path inside dest, rejecting traversal."""
    if not isinstance(name, str) or not name or "\x00" in name:
        return None
    normalized = name.replace("\\", "/")
    if normalized.startswith("/") or re.match(r"^[A-Za-z]:", normalized):
        raise ApiError(400, "archive_bad_path")
    parts = [part for part in normalized.split("/") if part not in ("", ".")]
    if not parts:
        return None
    if ".." in parts:
        raise ApiError(400, "archive_bad_path")
    target = dest.joinpath(*parts)
    try:
        target.relative_to(dest)
    except ValueError:
        raise ApiError(400, "archive_bad_path")
    return target


def copy_extracted_stream(src, out, stats: dict[str, int]) -> None:
    while True:
        chunk = src.read(CHUNK)
        if not chunk:
            break
        stats["bytes"] += len(chunk)
        if stats["bytes"] > MAX_EXTRACT_BYTES:
            raise ApiError(413, "archive_too_big")
        out.write(chunk)


def extract_archive(source: Path, dest: Path) -> int:
    detected = archive_kind(source.name)
    if not detected:
        raise ApiError(400, "archive_unsupported")
    kind, stem = detected
    stats = {"files": 0, "bytes": 0}

    def account(size: int) -> None:
        stats["files"] += 1
        if stats["files"] > MAX_EXTRACT_FILES:
            raise ApiError(413, "archive_too_many_files")
        if size > MAX_EXTRACT_BYTES:
            raise ApiError(413, "archive_too_big")

    if kind == "zip":
        with zipfile.ZipFile(source) as archive:
            for info in archive.infolist():
                target = safe_extract_target(dest, info.filename)
                if target is None:
                    continue
                if stat.S_ISLNK(info.external_attr >> 16):
                    continue
                if info.flag_bits & 0x1:
                    raise ApiError(400, "archive_encrypted")
                if info.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                account(info.file_size)
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(info) as src, open(target, "wb") as out:
                    copy_extracted_stream(src, out, stats)
    elif kind == "tar":
        with tarfile.open(source, "r:*") as archive:
            for member in archive:
                target = safe_extract_target(dest, member.name)
                if target is None:
                    continue
                if member.isdir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                if not member.isfile():
                    continue
                account(member.size)
                target.parent.mkdir(parents=True, exist_ok=True)
                src = archive.extractfile(member)
                if src is None:
                    continue
                with src, open(target, "wb") as out:
                    copy_extracted_stream(src, out, stats)
    else:
        target = dest / (Path(stem).name or "file")
        if target.name in (".", ".."):
            target = dest / "file"
        stats["files"] = 1
        opener = {"gzip": gzip.open, "bzip2": bz2.open, "xz": lzma.open}[kind]
        with opener(source, "rb") as src, open(target, "wb") as out:
            copy_extracted_stream(src, out, stats)

    return stats["files"]


def ignore_symlinks(directory: str, names: list[str]) -> list[str]:
    return [name for name in names if os.path.islink(os.path.join(directory, name))]


def parse_disposition(value: str) -> dict[str, str]:
    params: dict[str, str] = {}
    for match in re.finditer(r';\s*([\w*-]+)\s*=\s*("(?:[^"\\]|\\.)*"|[^;]+)', value):
        key = match.group(1).lower()
        val = match.group(2).strip()
        if val.startswith('"') and val.endswith('"'):
            val = re.sub(r"\\(.)", r"\1", val[1:-1])
        params[key] = val
    return params


def decode_filename(name: str) -> str:
    """Decode RFC 2231 filename* if the browser sent one, else fix up raw UTF-8."""
    if "filename*" in name:
        value = name["filename*"]
        if "''" in value:
            charset, _, encoded = value.partition("''")
            try:
                return urllib.parse.unquote(encoded, encoding=charset or "utf-8", errors="replace")
            except LookupError:
                pass
    return name.get("filename", "")


class StreamReader:
    """Small buffered reader used by the streaming multipart parser."""

    def __init__(self, rfile, max_total: int, content_length: int):
        self.rfile = rfile
        self.buf = b""
        self.max_total = max_total
        self.remaining = content_length
        self.total = 0

    def _fill(self, size: int = 65536) -> bool:
        if self.remaining <= 0:
            return False
        chunk = self.rfile.read(min(size, self.remaining))
        if not chunk:
            raise ApiError(400, "request_truncated")
        self.remaining -= len(chunk)
        self.total += len(chunk)
        if self.total > self.max_total:
            raise ApiError(413, "request_too_large")
        self.buf += chunk
        return True

    def read_exact(self, size: int) -> bytes:
        while len(self.buf) < size:
            if not self._fill():
                raise ApiError(400, "multipart_invalid")
        out, self.buf = self.buf[:size], self.buf[size:]
        return out

    def read_until(self, delim: bytes, limit: int = 65536) -> bytes:
        while True:
            idx = self.buf.find(delim)
            if idx >= 0:
                out, self.buf = self.buf[:idx], self.buf[idx + len(delim):]
                return out
            if len(self.buf) > limit:
                raise ApiError(413, "header_too_large")
            if not self._fill():
                raise ApiError(400, "multipart_invalid")

    def stream_until(self, delim: bytes, out, limit: int) -> int:
        keep = len(delim) - 1
        written = 0
        while True:
            idx = self.buf.find(delim)
            if idx >= 0:
                chunk, self.buf = self.buf[:idx], self.buf[idx + len(delim):]
                out.write(chunk)
                written += len(chunk)
                if written > limit:
                    raise ApiError(413, "file_too_large")
                return written
            if len(self.buf) > keep:
                chunk, self.buf = self.buf[:-keep], self.buf[-keep:]
                out.write(chunk)
                written += len(chunk)
                if written > limit:
                    raise ApiError(413, "file_too_large")
            if not self._fill():
                raise ApiError(400, "multipart_invalid")


def build_session(username: str) -> str:
    expires = int(time.time()) + SESSION_DAYS * 86400
    payload = f"{username}|{expires}"
    signature = hmac.new(SECRET, payload.encode(), hashlib.sha256).hexdigest()
    raw = f"{payload}|{signature}".encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def read_session(token: str) -> str | None:
    try:
        padded = token + "=" * (-len(token) % 4)
        raw = base64.urlsafe_b64decode(padded.encode()).decode()
        username, expires, signature = raw.rsplit("|", 2)
        if int(expires) < time.time() or not role_for_user(username):
            return None
        expected = hmac.new(
            SECRET, f"{username}|{expires}".encode(), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(signature, expected):
            return None
        return username
    except Exception:
        return None


def decode_text(data: bytes) -> str:
    for encoding in ("utf-8", "cp1251", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", "replace")


_login_lock = threading.Lock()
_login_failures: dict[str, tuple[int, float]] = {}
MAX_LOGIN_FAILURES = 5
LOGIN_LOCK_SECONDS = 60


# --------------------------------------------------------------------------- #
# HTTP handler
# --------------------------------------------------------------------------- #

class Handler(BaseHTTPRequestHandler):
    server_version = "hlfs/1.0"
    protocol_version = "HTTP/1.1"
    timeout = 180

    # -- plumbing ----------------------------------------------------------- #

    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write(
            "%s [%s] %s\n"
            % (self.address_string(), self.log_date_time_string(), fmt % args)
        )
        sys.stderr.flush()

    def send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        self._sent = True
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    def read_body_json(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ApiError(400, "length_invalid")
        if length > 1024 * 1024:
            self.close_connection = True
            raise ApiError(413, "request_too_large")
        if length <= 0:
            self._body_consumed = True
            return {}
        data = self.rfile.read(length)
        self._body_consumed = True
        if not data:
            return {}
        try:
            value = json.loads(data.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ApiError(400, "json_invalid")
        if not isinstance(value, dict):
            raise ApiError(400, "json_object_expected")
        return value

    def current_user(self) -> str | None:
        raw = self.headers.get("Cookie")
        if not raw:
            return None
        try:
            cookie = SimpleCookie()
            cookie.load(raw)
            morsel = cookie.get(COOKIE_NAME)
            if not morsel:
                return None
            return read_session(morsel.value)
        except Exception:
            return None

    def require_auth(self) -> str:
        user = self.current_user()
        if not user:
            raise ApiError(401, "auth_required")
        return user

    def require_admin(self) -> str:
        user = self.require_auth()
        if role_for_user(user) != "admin":
            raise ApiError(403, "admin_only")
        return user

    def check_origin(self) -> None:
        origin = self.headers.get("Origin")
        if not origin:
            return
        parsed = urllib.parse.urlsplit(origin)
        if parsed.netloc != self.headers.get("Host", ""):
            raise ApiError(403, "origin_rejected")

    def abort_unread_body(self) -> None:
        """Avoid keep-alive desync when rejecting a request before reading it."""
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length > 1024 * 1024:
            self.close_connection = True
            return
        try:
            if length:
                self.rfile.read(length)
            self._body_consumed = True
        except Exception:
            self.close_connection = True

    def query(self) -> dict[str, list[str]]:
        return urllib.parse.parse_qs(
            urllib.parse.urlsplit(self.path).query, keep_blank_values=True
        )

    def query_one(self, key: str, default: str = "") -> str:
        return self.query().get(key, [default])[0]

    def request_paths(self, data: dict) -> tuple[list[str], bool]:
        """Read a single `path` or a bulk `paths` list from a JSON request."""
        raw = data.get("paths")
        single = not isinstance(raw, list)
        if single:
            values = [data.get("path", "")]
        else:
            values = raw
        if not values:
            raise ApiError(400, "no_items")
        if len(values) > MAX_ARCHIVE_ITEMS:
            raise ApiError(400, "too_many_items")
        paths = []
        for value in values:
            if not isinstance(value, str):
                raise ApiError(400, "invalid_path")
            paths.append(value)
        return paths, single

    # -- dispatch ----------------------------------------------------------- #

    def do_GET(self) -> None:  # noqa: N802
        self._sent = False
        try:
            self.handle_get()
        except ApiError as exc:
            if not self._sent:
                self.send_json(exc.status, exc.payload())
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except Exception:
            traceback.print_exc()
            if not self._sent:
                try:
                    self.send_json(
                        500,
                        {"error": localized("errors.internal"), "code": "internal"},
                    )
                except Exception:
                    pass
            self.close_connection = True

    def do_POST(self) -> None:  # noqa: N802
        self._sent = False
        self._body_consumed = False
        try:
            self.check_origin()
            self.handle_post()
        except ApiError as exc:
            if not self._body_consumed:
                # The request body (or part of it) is still in the socket.
                # Close the connection so it cannot corrupt the next request.
                self.close_connection = True
            if not self._sent:
                self.send_json(exc.status, exc.payload())
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except Exception:
            traceback.print_exc()
            if not self._sent:
                try:
                    self.send_json(
                        500,
                        {"error": localized("errors.internal"), "code": "internal"},
                    )
                except Exception:
                    pass
            self.close_connection = True

    # -- GET routes --------------------------------------------------------- #

    def handle_get(self) -> None:
        path = urllib.parse.urlsplit(self.path).path
        if path == "/":
            self.serve_index()
        elif path == "/healthz":
            self.send_json(200, {"status": "ok"})
        elif path.startswith("/static/"):
            self.serve_static(path[len("/static/"):])
        elif path == "/api/languages":
            self.send_json(
                200,
                {
                    "languages": available_languages(),
                    "default": default_language(),
                },
            )
        elif path == "/api/session":
            user = self.current_user()
            self.send_json(
                200,
                {
                    "authenticated": bool(user),
                    "user": user,
                    "role": role_for_user(user) if user else None,
                },
            )
        elif path == "/api/users":
            self.api_users_get()
        elif path == "/api/settings":
            self.api_settings_get()
        elif path == "/api/settings/browse":
            self.api_settings_browse()
        elif path == "/api/list":
            self.api_list()
        elif path == "/api/download":
            self.api_download(inline=False)
        elif path == "/api/archive":
            self.api_archive()
        elif path == "/api/raw":
            self.api_download(inline=True)
        elif path == "/api/text":
            self.api_text()
        elif path == "/favicon.ico":
            self.serve_static("favicon.svg")
        else:
            raise ApiError(404, "page_not_found")

    def serve_index(self) -> None:
        try:
            data = (STATIC_DIR / "index.html").read_bytes()
        except OSError:
            raise ApiError(500, "index_missing")
        csp = (
            "default-src 'self'; "
            "img-src 'self' data: blob:; "
            "media-src 'self' blob:; "
            "style-src 'self' 'unsafe-inline'; "
            "script-src 'self'; "
            "connect-src 'self'; "
            "font-src 'self'; "
            "frame-src 'self'; "
            "object-src 'none'; "
            "base-uri 'none'; "
            "form-action 'self'; "
            "frame-ancestors 'none'"
        )
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Security-Policy", csp)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self._sent = True
        self.wfile.write(data)

    def serve_static(self, name: str) -> None:
        if not re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*", name or ""):
            raise ApiError(404, "file_not_found")
        try:
            target = (STATIC_DIR / name).resolve()
            target.relative_to(STATIC_DIR.resolve())
        except (OSError, ValueError):
            raise ApiError(404, "file_not_found")
        if not target.is_file():
            raise ApiError(404, "file_not_found")
        ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in (
            "application/javascript",
            "application/json",
        ):
            ctype += "; charset=utf-8"
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self._sent = True
        self.wfile.write(data)

    def api_list(self) -> None:
        rel = self.query_one("path")
        path = resolve_read(rel)
        if not path.is_dir():
            raise ApiError(404, "folder_not_found")

        entries = []
        dirs = files = 0
        with os.scandir(path) as iterator:
            for entry in iterator:
                if entry.name.startswith(".") and not SHOW_HIDDEN:
                    continue
                is_link = entry.is_symlink()
                try:
                    is_dir = entry.is_dir()
                    stat = entry.stat()
                except OSError:
                    continue
                if is_link:
                    try:
                        real = Path(entry.path).resolve()
                    except OSError:
                        continue
                    if real != ROOT and ROOT not in real.parents:
                        continue
                if is_dir:
                    dirs += 1
                    kind = "dir"
                    size = 0
                else:
                    files += 1
                    kind = "file"
                    size = stat.st_size
                suffix = Path(entry.name).suffix.lower().lstrip(".")
                entries.append(
                    {
                        "name": entry.name,
                        "type": kind,
                        "size": size,
                        "mtime": int(stat.st_mtime),
                        "ext": suffix,
                        "link": is_link,
                    }
                )

        entries.sort(key=lambda item: (item["type"] != "dir", item["name"].casefold()))
        parts = clean_parts(rel)
        parent = "/".join(parts[:-1]) if parts else None
        user = self.current_user()
        role = role_for_user(user) if user else None
        disk = None
        if role == "admin":
            usage = shutil.disk_usage(ROOT)
            disk = {
                "total": usage.total,
                "used": usage.used,
                "free": usage.free,
            }
        self.send_json(
            200,
            {
                "path": "/".join(parts),
                "parent": parent,
                "entries": entries,
                "counts": {"dirs": dirs, "files": files},
                "auth": bool(user),
                "user": user,
                "role": role,
                "disk": disk,
            },
        )

    # -- users -------------------------------------------------------------- #

    def users_payload(self) -> dict:
        return {"admin": USERNAME, "users": list_users()}

    def api_users_get(self) -> None:
        self.require_admin()
        self.send_json(200, self.users_payload())

    def api_users_save(self) -> None:
        self.require_admin()
        data = self.read_body_json()
        action = data.get("action")
        if action == "add":
            username = validate_username(data.get("username"))
            password = validate_password(data.get("password"))
            create_user(username, password)
            self.send_json(200, {"ok": True, "user": username, **self.users_payload()})
            return
        if action == "reset":
            username = data.get("username")
            if not isinstance(username, str) or not username:
                raise ApiError(400, "bad_username")
            if username == USERNAME:
                raise ApiError(403, "admin_password_profile")
            password = validate_password(data.get("password"))
            reset_user_password(username, password)
            self.send_json(200, {"ok": True, "user": username, **self.users_payload()})
            return
        if action == "delete":
            username = data.get("username")
            if not isinstance(username, str) or not username:
                raise ApiError(400, "bad_username")
            if username == USERNAME:
                raise ApiError(403, "admin_delete_forbidden")
            delete_user(username)
            self.send_json(200, {"ok": True, **self.users_payload()})
            return
        raise ApiError(400, "unknown_action")

    def api_password_change(self) -> None:
        user = self.require_auth()
        data = self.read_body_json()
        current = data.get("current")
        if not isinstance(current, str) or not current:
            raise ApiError(400, "current_password_required")
        new_password = validate_password(data.get("new"))
        if user == USERNAME:
            record = get_admin_record()
            ok = verify_password(current, record) if record else False
            if not ok:
                raise ApiError(403, "current_password_wrong")
            set_admin_password(new_password)
        else:
            record = get_user_record(user)
            if not record or not verify_password(current, record):
                raise ApiError(403, "current_password_wrong")
            reset_user_password(user, new_password)
        self.send_json(200, {"ok": True, "user": user})

    # -- settings ----------------------------------------------------------- #

    def api_settings_get(self) -> None:
        self.require_admin()
        self.send_json(
            200,
            {
                "files_dir": active_files_dir(),
                "storage_root": str(BASE_ROOT),
                "site_name": SITE_NAME,
                "max_upload": MAX_UPLOAD,
            },
        )

    def api_settings_browse(self) -> None:
        self.require_admin()
        folder = resolve_storage_dir(self.query_one("path"))
        rel = "" if folder == BASE_ROOT else folder.relative_to(BASE_ROOT).as_posix()
        dirs = []
        with os.scandir(folder) as iterator:
            for entry in iterator:
                if entry.name.startswith(".") and not SHOW_HIDDEN:
                    continue
                try:
                    if not entry.is_dir():
                        continue
                    real = Path(entry.path).resolve()
                except OSError:
                    continue
                if real != BASE_ROOT and BASE_ROOT not in real.parents:
                    continue
                child = f"{rel}/{entry.name}" if rel else entry.name
                dirs.append({"name": entry.name, "path": child})
        dirs.sort(key=lambda item: item["name"].casefold())
        parent = None if not rel else "/".join(rel.split("/")[:-1])
        self.send_json(200, {"path": rel, "parent": parent, "dirs": dirs})

    def api_settings_save(self) -> None:
        self.require_admin()
        data = self.read_body_json()
        files_dir = data.get("files_dir", "")
        if not isinstance(files_dir, str):
            raise ApiError(400, "invalid_path")
        files_dir = files_dir.strip()
        if files_dir.startswith("/"):
            raise ApiError(400, "path_leading_slash")
        relative = set_files_dir(files_dir)
        self.send_json(200, {"ok": True, "files_dir": relative})

    def archive_paths(self, rels: list[str], root_code: str) -> list[Path]:
        if not rels:
            raise ApiError(400, "archive_empty")
        if len(rels) > MAX_ARCHIVE_ITEMS:
            raise ApiError(400, "archive_too_many_items")

        paths: list[Path] = []
        seen: set[str] = set()
        for rel in rels:
            if not isinstance(rel, str):
                raise ApiError(400, "invalid_path")
            path = resolve_entry(rel, must_exist=True)
            if path == ROOT:
                raise ApiError(403, root_code)
            if path.is_symlink():
                raise ApiError(400, "symlinks_unsupported")
            real = path.resolve()
            if real != ROOT and ROOT not in real.parents:
                raise ApiError(403, "invalid_path")
            if not real.exists():
                raise ApiError(404, "path_not_found")
            key = str(path)
            if key not in seen:
                seen.add(key)
                paths.append(path)
        return paths

    def dedupe_archive_paths(self, paths: list[Path]) -> list[Path]:
        unique: list[Path] = []
        seen: set[str] = set()
        for path in sorted(paths, key=lambda item: len(item.parts)):
            key = str(path)
            if key in seen:
                continue
            seen.add(key)
            # If a parent directory is already selected, do not add its children twice.
            if any(parent != path and parent in path.parents for parent in unique):
                continue
            unique.append(path)
        return unique

    def api_archive(self) -> None:
        rels = self.query().get("path", [])
        if not rels:
            raise ApiError(400, "download_empty")
        paths = self.archive_paths(rels, "root_download_forbidden")
        self.send_archive(paths)

    def api_compress(self) -> None:
        self.require_auth()
        data = self.read_body_json()
        rels, _ = self.request_paths(data)
        target = resolve_entry(str(data.get("target", "") or ""), must_exist=True)
        if not target.is_dir():
            raise ApiError(400, "archive_folder_missing")
        if target.is_symlink():
            raise ApiError(400, "symlinks_unsupported")
        real_target = target.resolve()
        if real_target != ROOT and ROOT not in real_target.parents:
            raise ApiError(403, "invalid_path")

        paths = self.archive_paths(rels, "root_archive_forbidden")
        unique = self.dedupe_archive_paths(paths)
        if not unique:
            raise ApiError(400, "archive_empty")
        for path in unique:
            real = path.resolve()
            if real.is_dir() and (real == real_target or real in real_target.parents):
                raise ApiError(400, "archive_inside_source")

        parents = [path.parent for path in unique]
        base = Path(os.path.commonpath([str(parent) for parent in parents]))
        if base != ROOT and ROOT not in base.parents:
            raise ApiError(403, "invalid_path")

        if len(unique) == 1:
            archive_name = unique[0].name
            if not archive_name.lower().endswith(".zip"):
                archive_name += ".zip"
        else:
            archive_name = time.strftime("hlfs-%Y%m%d-%H%M%S.zip")

        spool = tempfile.SpooledTemporaryFile(
            max_size=ARCHIVE_MEMORY_LIMIT, mode="w+b"
        )
        destination: Path | None = None
        try:
            with zipfile.ZipFile(
                spool, "w", compression=zipfile.ZIP_DEFLATED, allowZip64=True
            ) as archive:
                for path in unique:
                    arcname = path.relative_to(base).as_posix()
                    self.add_to_archive(archive, path, arcname)
            size = spool.tell()
            spool.seek(0)

            destination = unique_path(target / archive_name)
            with open(destination, "wb") as out:
                shutil.copyfileobj(spool, out, CHUNK)
        except Exception:
            if destination is not None:
                try:
                    destination.unlink()
                except OSError:
                    pass
            raise
        finally:
            spool.close()

        self.send_json(
            200,
            {
                "ok": True,
                "name": destination.name,
                "path": rel_of(destination),
                "size": size,
            },
        )

    def api_extract(self) -> None:
        self.require_auth()
        data = self.read_body_json()
        source = resolve_entry(str(data.get("path", "") or ""), must_exist=True)
        if source == ROOT or source.is_dir():
            raise ApiError(400, "archive_file_required")
        if source.is_symlink():
            raise ApiError(400, "symlinks_unsupported")
        real_source = source.resolve()
        if real_source != ROOT and ROOT not in real_source.parents:
            raise ApiError(403, "invalid_path")
        if not real_source.is_file():
            raise ApiError(404, "file_not_found")

        detected = archive_kind(source.name)
        if not detected:
            raise ApiError(400, "archive_unsupported")
        stem = Path(detected[1]).name.strip() or "archive"
        destination = unique_path(source.parent / stem)
        try:
            destination.mkdir()
        except OSError as exc:
            raise ApiError(500, "mkdir_failed", detail=exc.strerror or str(exc))

        try:
            extracted = extract_archive(source, destination)
        except ApiError:
            shutil.rmtree(destination, ignore_errors=True)
            raise
        except (zipfile.BadZipFile, tarfile.TarError, EOFError, OSError) as exc:
            shutil.rmtree(destination, ignore_errors=True)
            raise ApiError(400, "extract_failed", detail=str(exc))

        self.send_json(
            200,
            {
                "ok": True,
                "name": destination.name,
                "path": rel_of(destination),
                "extracted": extracted,
            },
        )

    def send_archive(self, paths: list[Path]) -> None:
        """Build a ZIP archive in memory/on disk, then stream it to the client."""
        unique = self.dedupe_archive_paths(paths)
        if not unique:
            raise ApiError(400, "download_empty")
        if len(unique) > MAX_ARCHIVE_ITEMS:
            raise ApiError(400, "archive_too_many_items")

        parents = [path.parent for path in unique]
        base = Path(os.path.commonpath([str(parent) for parent in parents]))
        if base != ROOT and ROOT not in base.parents:
            raise ApiError(403, "invalid_path")

        if len(unique) == 1:
            archive_name = unique[0].name
            if not archive_name.lower().endswith(".zip"):
                archive_name += ".zip"
        else:
            archive_name = time.strftime("hlfs-%Y%m%d-%H%M%S.zip")

        spool = tempfile.SpooledTemporaryFile(
            max_size=ARCHIVE_MEMORY_LIMIT, mode="w+b"
        )
        try:
            with zipfile.ZipFile(
                spool, "w", compression=zipfile.ZIP_DEFLATED, allowZip64=True
            ) as archive:
                for path in unique:
                    arcname = path.relative_to(base).as_posix()
                    self.add_to_archive(archive, path, arcname)
            size = spool.tell()
            spool.seek(0)

            fallback = archive_name.encode("ascii", "ignore").decode() or "archive.zip"
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Length", str(size))
            self.send_header(
                "Content-Disposition",
                "attachment; "
                f"filename=\"{fallback}\"; "
                f"filename*=UTF-8''{urllib.parse.quote(archive_name)}",
            )
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self._sent = True

            while True:
                chunk = spool.read(CHUNK)
                if not chunk:
                    break
                self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except OSError as exc:
            raise ApiError(500, "archive_create_failed", detail=exc.strerror or str(exc))
        finally:
            spool.close()

    def add_to_archive(self, archive: zipfile.ZipFile, path: Path, arcname: str) -> None:
        if path.is_symlink():
            return
        try:
            if path.is_dir():
                info = zipfile.ZipInfo(arcname.rstrip("/") + "/")
                info.external_attr = (0o40755 << 16) | 0x10
                info.compress_type = zipfile.ZIP_STORED
                archive.writestr(info, b"")
                children = sorted(
                    path.iterdir(), key=lambda child: (not child.is_dir(), child.name.casefold())
                )
                for child in children:
                    if child.name.startswith(".") and not SHOW_HIDDEN:
                        continue
                    self.add_to_archive(
                        archive, child, f"{arcname.rstrip('/')}/{child.name}"
                    )
            elif path.is_file():
                archive.write(path, arcname)
        except OSError as exc:
            raise ApiError(
                500,
                "read_failed",
                name=path.name,
                detail=exc.strerror or str(exc),
            )

    def api_download(self, inline: bool) -> None:
        rel = self.query_one("path")
        path = resolve_read(rel)
        if path.is_dir():
            if inline:
                raise ApiError(404, "file_not_found")
            self.send_archive([path])
            return
        if not path.is_file():
            raise ApiError(404, "file_not_found")

        stat = path.stat()
        size = stat.st_size
        ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in (
            "application/javascript",
            "application/json",
            "application/xml",
        ):
            ctype += "; charset=utf-8"
        if inline and ctype == "application/octet-stream":
            ctype = "text/plain; charset=utf-8"

        start, end = 0, size - 1
        status = HTTPStatus.OK
        range_header = self.headers.get("Range", "")
        if range_header and size > 0:
            match = re.fullmatch(r"bytes=(\d*)-(\d*)", range_header.strip())
            if match:
                first, last = match.group(1), match.group(2)
                if not first and last:
                    length = int(last)
                    if length > 0:
                        start = max(0, size - length)
                        end = size - 1
                        status = HTTPStatus.PARTIAL_CONTENT
                else:
                    start = int(first or 0)
                    end = int(last) if last else size - 1
                    end = min(end, size - 1)
                    if start >= size or start > end:
                        self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                        self.send_header("Content-Range", f"bytes */{size}")
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                        self._sent = True
                        return
                    status = HTTPStatus.PARTIAL_CONTENT

        length = max(0, end - start + 1) if size else 0
        fallback = path.name.encode("ascii", "ignore").decode() or "file"
        disposition = "inline" if inline else "attachment"

        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        if status == HTTPStatus.PARTIAL_CONTENT:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header(
            "Content-Disposition",
            f"{disposition}; filename=\"{fallback}\"; filename*=UTF-8''{urllib.parse.quote(path.name)}",
        )
        self.send_header("Cache-Control", "private, max-age=120")
        self.send_header("X-Content-Type-Options", "nosniff")
        if inline and (
            ctype.startswith("text/html")
            or ctype.startswith("image/svg")
            or ctype.startswith("application/xhtml")
            or ctype.startswith("application/xml")
        ):
            # Keep user-supplied markup/svg from running scripts on our origin.
            self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
        self.end_headers()
        self._sent = True

        if length == 0:
            return
        try:
            with path.open("rb") as fileobj:
                fileobj.seek(start)
                remaining = length
                while remaining > 0:
                    chunk = fileobj.read(min(CHUNK, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True

    def api_text(self) -> None:
        rel = self.query_one("path")
        path = resolve_read(rel)
        if not path.is_file():
            raise ApiError(404, "file_not_found")
        size = path.stat().st_size
        with path.open("rb") as fileobj:
            data = fileobj.read(TEXT_PREVIEW_LIMIT + 1)
        if b"\x00" in data[:4096]:
            raise ApiError(415, "binary_text")
        truncated = len(data) > TEXT_PREVIEW_LIMIT
        data = data[:TEXT_PREVIEW_LIMIT]
        self.send_json(
            200,
            {
                "text": decode_text(data),
                "truncated": truncated,
                "size": size,
                "name": path.name,
            },
        )

    # -- POST routes -------------------------------------------------------- #

    def handle_post(self) -> None:
        path = urllib.parse.urlsplit(self.path).path
        if path == "/api/login":
            self.api_login()
        elif path == "/api/logout":
            self.api_logout()
        elif path == "/api/upload":
            self.api_upload()
        elif path == "/api/mkdir":
            self.api_mkdir()
        elif path == "/api/rename":
            self.api_rename()
        elif path == "/api/delete":
            self.api_delete()
        elif path == "/api/extract":
            self.api_extract()
        elif path == "/api/compress":
            self.api_compress()
        elif path == "/api/users":
            self.api_users_save()
        elif path == "/api/password":
            self.api_password_change()
        elif path == "/api/settings":
            self.api_settings_save()
        elif path == "/api/copy":
            self.api_copy()
        elif path == "/api/move":
            self.api_move()
        else:
            raise ApiError(404, "method_not_found")

    def client_ip(self) -> str:
        return self.client_address[0]

    def api_login(self) -> None:
        ip = self.client_ip()
        now = time.time()
        with _login_lock:
            count, locked_until = _login_failures.get(ip, (0, 0.0))
            if locked_until > now:
                raise ApiError(429, "rate_limited")
            if locked_until and locked_until <= now:
                _login_failures.pop(ip, None)

        data = self.read_body_json()
        username = data.get("username", "")
        password = data.get("password", "")
        if not isinstance(username, str) or not isinstance(password, str):
            raise ApiError(400, "credentials_invalid")

        role = None
        pass_ok = False
        if username == USERNAME:
            user_ok = hmac.compare_digest(username.encode(), USERNAME.encode())
            record = get_admin_record()
            pass_ok = (
                verify_password(password, record)
                if record
                else hmac.compare_digest(password.encode(), PASSWORD.encode())
            )
            role = "admin"
        else:
            record = get_user_record(username)
            user_ok = record is not None
            pass_ok = verify_password(password, record) if record else False
            role = "user" if record else None
        if not (user_ok and pass_ok):
            with _login_lock:
                count, _ = _login_failures.get(ip, (0, 0.0))
                count += 1
                if count >= MAX_LOGIN_FAILURES:
                    _login_failures[ip] = (0, now + LOGIN_LOCK_SECONDS)
                else:
                    _login_failures[ip] = (count, 0.0)
            raise ApiError(401, "credentials_wrong")

        with _login_lock:
            _login_failures.pop(ip, None)
        token = build_session(username)
        cookie = (
            f"{COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; "
            f"Max-Age={SESSION_DAYS * 86400}"
        )
        self.send_response(200)
        body = json.dumps({"ok": True, "user": username, "role": role}).encode("utf-8")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Set-Cookie", cookie)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self._sent = True
        self.wfile.write(body)

    def api_logout(self) -> None:
        self.abort_unread_body()
        body = json.dumps({"ok": True}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header(
            "Set-Cookie",
            f"{COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
        )
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self._sent = True
        self.wfile.write(body)

    def api_mkdir(self) -> None:
        self.require_auth()
        data = self.read_body_json()
        name = validate_name(data.get("name"))
        base = resolve_entry(str(data.get("path", "") or ""), must_exist=True)
        if not base.is_dir():
            raise ApiError(400, "parent_missing")
        target = base / name
        if target.exists() or target.is_symlink():
            raise ApiError(409, "name_taken")
        try:
            target.mkdir()
        except OSError as exc:
            raise ApiError(500, "mkdir_failed", detail=exc.strerror or str(exc))
        self.send_json(
            200,
            {
                "ok": True,
                "name": name,
                "path": rel_of(target),
            },
        )

    def api_rename(self) -> None:
        self.require_auth()
        data = self.read_body_json()
        source = resolve_entry(str(data.get("path", "") or ""), must_exist=True)
        if source == ROOT:
            raise ApiError(403, "root_rename_forbidden")
        name = validate_name(data.get("name"))
        target = source.parent / name
        if target.exists() or target.is_symlink():
            raise ApiError(409, "name_taken")
        try:
            source.rename(target)
        except OSError as exc:
            raise ApiError(500, "rename_failed", detail=exc.strerror or str(exc))
        self.send_json(200, {"ok": True, "path": rel_of(target), "name": name})

    def api_delete(self) -> None:
        self.require_auth()
        data = self.read_body_json()
        paths, single = self.request_paths(data)
        results: list[dict] = []
        errors: list[dict] = []
        for raw in paths:
            try:
                target = resolve_entry(raw, must_exist=True)
                if target == ROOT:
                    raise ApiError(403, "root_delete_forbidden")
                if target.is_dir() and not target.is_symlink():
                    shutil.rmtree(target)
                else:
                    target.unlink()
                results.append({"ok": True, "path": raw, "name": target.name})
            except ApiError as exc:
                if single:
                    raise
                errors.append({"path": raw, **exc.payload()})
            except OSError as exc:
                if single:
                    raise ApiError(500, "delete_failed", detail=exc.strerror or str(exc))
                failure = ApiError(
                    500, "delete_failed", detail=exc.strerror or str(exc)
                )
                errors.append({"path": raw, **failure.payload()})
        if single:
            self.send_json(200, {"ok": True})
            return
        self.send_json(
            200,
            {
                "ok": not errors,
                "deleted": len(results),
                "results": results,
                "errors": errors,
            },
        )

    def api_copy(self) -> None:
        self.require_auth()
        self.transfer_entries(move=False)

    def api_move(self) -> None:
        self.require_auth()
        self.transfer_entries(move=True)

    def transfer_entries(self, move: bool) -> None:
        data = self.read_body_json()
        paths, single = self.request_paths(data)
        target_rel = str(data.get("target", "") or "")
        dest_dir = resolve_entry(target_rel, must_exist=True)
        if not dest_dir.is_dir():
            raise ApiError(400, "target_missing")
        real_dest = dest_dir.resolve()
        if real_dest != ROOT and ROOT not in real_dest.parents:
            raise ApiError(403, "invalid_path")

        results: list[dict] = []
        errors: list[dict] = []
        for raw in paths:
            try:
                source = resolve_entry(raw, must_exist=True)
                target = (
                    self.move_path(source, real_dest)
                    if move
                    else self.copy_path(source, real_dest)
                )
                results.append(
                    {
                        "ok": True,
                        "source": raw,
                        "name": target.name,
                        "path": rel_of(target),
                        "type": "dir" if target.is_dir() else "file",
                    }
                )
            except ApiError as exc:
                if single:
                    raise
                errors.append({"path": raw, **exc.payload()})
            except (OSError, shutil.Error) as exc:
                detail = getattr(exc, "strerror", None) or str(exc)
                failure = ApiError(
                    500, "move_failed" if move else "copy_failed", detail=detail
                )
                if single:
                    raise failure
                errors.append({"path": raw, **failure.payload()})

        if single:
            result = results[0]
            self.send_json(
                200,
                {
                    "ok": True,
                    "name": result["name"],
                    "path": result["path"],
                    "type": result["type"],
                },
            )
            return
        self.send_json(
            200,
            {
                "ok": not errors,
                "results": results,
                "errors": errors,
            },
        )

    def copy_path(self, source: Path, real_dest: Path) -> Path:
        if source == ROOT:
            raise ApiError(403, "root_copy_forbidden")
        if source.is_symlink():
            raise ApiError(400, "symlinks_unsupported")
        real_source = source.resolve()
        if real_source != ROOT and ROOT not in real_source.parents:
            raise ApiError(403, "invalid_path")
        if real_source.is_dir() and (
            real_dest == real_source or real_source in real_dest.parents
        ):
            raise ApiError(400, "copy_into_self")
        target = unique_path(real_dest / source.name)
        if real_source.is_dir():
            shutil.copytree(real_source, target, ignore=ignore_symlinks)
        else:
            shutil.copy2(real_source, target)
        return target

    def move_path(self, source: Path, real_dest: Path) -> Path:
        if source == ROOT:
            raise ApiError(403, "root_move_forbidden")
        if source.is_symlink():
            raise ApiError(400, "symlinks_unsupported")
        real_source = source.resolve()
        if real_source != ROOT and ROOT not in real_source.parents:
            raise ApiError(403, "invalid_path")
        if real_source.parent == real_dest:
            raise ApiError(400, "already_in_folder")
        if real_source.is_dir() and (
            real_dest == real_source or real_source in real_dest.parents
        ):
            raise ApiError(400, "move_into_self")
        target = unique_path(real_dest / source.name)
        shutil.move(str(real_source), str(target))
        return target

    def api_upload(self) -> None:
        try:
            self.require_auth()
        except ApiError:
            self.abort_unread_body()
            raise
        ctype = self.headers.get("Content-Type", "")
        if not ctype.lower().startswith("multipart/form-data"):
            self.abort_unread_body()
            raise ApiError(400, "multipart_expected")
        match = re.search(r'boundary="?([^";]+)"?', ctype)
        if not match:
            self.abort_unread_body()
            raise ApiError(400, "boundary_missing")
        boundary = match.group(1).strip().encode("latin-1")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.close_connection = True
            raise ApiError(400, "length_invalid")
        if length <= 0:
            raise ApiError(400, "request_empty")
        if length > MAX_UPLOAD:
            self.close_connection = True
            raise ApiError(413, "request_too_large")

        rel = self.query_one("path")
        target_dir = resolve_entry(rel, must_exist=True)
        if not target_dir.is_dir():
            self.close_connection = True
            raise ApiError(400, "target_missing")

        reader = StreamReader(self.rfile, MAX_UPLOAD, length)
        saved: list[dict] = []
        first = True
        while True:
            if first:
                reader.read_until(b"--" + boundary, limit=4096)
                first = False
            tail = reader.read_exact(2)
            if tail == b"--":
                break
            if tail != b"\r\n":
                raise ApiError(400, "multipart_invalid")
            raw_headers = reader.read_until(b"\r\n\r\n", limit=16384)
            headers_text = raw_headers.decode("utf-8", "replace")
            disposition = ""
            for line in headers_text.split("\r\n"):
                if line.lower().startswith("content-disposition:"):
                    disposition = line.split(":", 1)[1].strip()
                    break
            if not disposition:
                raise ApiError(400, "multipart_corrupt")
            params = parse_disposition(disposition)
            field_name = params.get("name", "")
            filename = decode_filename(params)
            if not filename:
                # Plain field (not used by the UI, but consumed safely).
                reader.read_until(b"\r\n--" + boundary, limit=1024 * 1024)
                continue

            filename = filename.replace("\\", "/").split("/")[-1].strip()
            filename = "".join(ch for ch in filename if ch >= " " and ch != "\x7f")
            if filename in ("", ".", ".."):
                raise ApiError(400, "filename_invalid")
            if len(filename.encode("utf-8")) > 255:
                filename = filename[:200]
            dest = unique_path(target_dir / filename)
            tmp = target_dir / f".hlfs-upload-{secrets.token_hex(8)}.part"
            try:
                with tmp.open("xb") as fileobj:
                    size = reader.stream_until(
                        b"\r\n--" + boundary, fileobj, MAX_UPLOAD
                    )
                    fileobj.flush()
                    os.fsync(fileobj.fileno())
                os.replace(tmp, dest)
                os.chmod(dest, 0o644)
            except ApiError:
                try:
                    tmp.unlink(missing_ok=True)
                except OSError:
                    pass
                raise
            except OSError as exc:
                try:
                    tmp.unlink(missing_ok=True)
                except OSError:
                    pass
                raise ApiError(500, "save_failed", detail=exc.strerror or str(exc))
            saved.append(
                {
                    "name": dest.name,
                    "original": filename,
                    "size": size,
                    "field": field_name,
                }
            )

        # Consume the trailing CRLF (and anything else left in the body) so that
        # the keep-alive connection stays in sync for the next request.
        if reader.remaining > 0:
            try:
                self.rfile.read(reader.remaining)
            except OSError:
                self.close_connection = True
        self._body_consumed = True

        if not saved:
            raise ApiError(400, "upload_empty")
        self.send_json(
            200,
            {"ok": True, "files": saved, "path": rel_of(target_dir)},
        )


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 64


def main() -> None:
    if not PASSWORD:
        sys.stderr.write("HLFS_PASSWORD is not set; refusing to start.\n")
        raise SystemExit(1)
    if not USERNAME:
        sys.stderr.write("HLFS_USER is empty; refusing to start.\n")
        raise SystemExit(1)
    ROOT.mkdir(parents=True, exist_ok=True)
    if not (STATIC_DIR / "index.html").is_file():
        sys.stderr.write(f"Missing UI files in {STATIC_DIR}\n")
        raise SystemExit(1)
    server = Server((HOST, PORT), Handler)

    def _request_shutdown(signum: int, frame: object) -> None:
        # shutdown() must run outside the serve_forever() thread.
        threading.Thread(target=server.shutdown, daemon=True).start()

    for signum in (signal.SIGTERM, signal.SIGINT):
        try:
            signal.signal(signum, _request_shutdown)
        except (ValueError, OSError):
            pass

    print(
        f"hlfs listening on http://{HOST}:{PORT} | root={ROOT} | user={USERNAME} "
        f"| max_upload={MAX_UPLOAD}",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
