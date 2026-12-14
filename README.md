# hlfs — HTTP/home local file server

hlfs is a small self-hosted file browser and upload server with a modern
dark/light UI. It runs on the Python standard library alone, keeps state in
SQLite and is short enough to read in an afternoon.

**English** · [Русский](README.ru.md)

![hlfs file browser](docs/preview-dark.png)

## Features

- **Browse:** folder tree, breadcrumbs, editable path bar, grid/list views,
  sorting, search and hidden-file toggle.
- **Download:** media seeking and resumable transfers via Range requests;
  files, folders or selections as on-the-fly ZIP archives.
- **Preview:** images, video, audio, PDF and text in the browser.
- **Manage:** drag & drop or button uploads streamed to disk with per-file
  progress; create, rename, copy, cut/paste and bulk delete; ZIP/TAR extract
  and ZIP compress. Paths are checked, name collisions get suffixes and
  zip-slip is blocked.
- **Accounts:** read-only guests, file-editing users, admin folder switching
  and user management, password policy, login rate limiting and HMAC-signed
  session cookies.
- **Languages:** Russian (primary) and English, switched in the header and
  remembered per browser; a new language is one JSON file in `static/locales/`.
- **State:** SQLite in WAL mode with a one-time import of legacy JSON.
- **Runtime:** no third-party dependencies, one process, systemd-ready;
  Docker and Compose variants; standard-library backend tests.

## Install

Python **3.11+** is the only requirement (`pip install` is never needed). Docker
is optional; the systemd installer needs Linux.

| Method | Best for | Files / state live in |
| --- | --- | --- |
| `docker compose up -d --build` | Most container hosts | named volumes |
| `docker compose -f docker-compose.hub.yml up -d` | Ready Docker Hub image, no build | named volumes |
| `docker compose -f docker-compose.bind.yml up -d --build` | Data in host directories | `./files`, `./state` |
| `docker build` + `docker run` | Manual container control | volumes or bind mounts |
| `sudo ./install.sh` | Clean Linux server, no Docker | `/srv/files`, `/var/lib/hlfs` |
| `python3 server.py` | Local testing and development | paths you choose |

All methods run the same `server.py` and store users, the admin password and
settings in SQLite.

### Quick start

```bash
git clone https://github.com/<owner>/hlfs.git && cd hlfs
HLFS_ROOT=./files \
HLFS_PASSWORD=secret \
HLFS_PORT=8080 \
HLFS_DB_FILE=./data/hlfs.sqlite3 \
HLFS_SECRET_FILE=./data/secret.key \
python3 server.py
```

Open <http://localhost:8080> and sign in as `admin` / `secret`. `HLFS_ROOT` is
created automatically; `make run` does the same. The default password is
`admin` — change it after the first login (it is stored as a PBKDF2 hash).

## Configuration

All settings are environment variables:

| Variable | Default | Description |
| --- | --- | --- |
| `HLFS_ROOT` | `/srv/files` | Directory exposed to visitors |
| `HLFS_HOST` | `0.0.0.0` | Listen address |
| `HLFS_PORT` | `8080` | Listen port |
| `HLFS_USER` | `admin` | Administrator login |
| `HLFS_PASSWORD` | `admin` | Bootstrap password, used only when creating the account |
| `HLFS_SESSION_DAYS` | `7` | Session cookie lifetime, days |
| `HLFS_MAX_UPLOAD` | `2147483648` | Max request body, bytes (2 GiB) |
| `HLFS_SITE_NAME` | `hlfs` | Site name from the settings API (not shown in the bundled UI) |
| `HLFS_SHOW_HIDDEN` | `0` | `1` shows dot-files |
| `HLFS_LANGUAGE` | `ru` | Server message language; must match a catalog in `static/locales/` |
| `HLFS_DB_FILE` | `HLFS_SETTINGS_FILE` with `.sqlite3` | SQLite database: users, admin password, settings |
| `HLFS_SECRET_FILE` | `/var/lib/hlfs/secret.key` | Session cookie signing key |
| `HLFS_SETTINGS_FILE` | `/var/lib/hlfs/settings.json` | Legacy JSON, imported once on first start |

`HLFS_PASSWORD` only creates the account when no password is stored yet;
afterwards the database value wins. Change the password in the UI or reset the
database. The server and Compose use port `8080`; the systemd installer and
`hlfs.env.example` use `80` via `CAP_NET_BIND_SERVICE`.

## Interface languages

Russian (primary) and English ship with the UI. The header button switches
instantly and stores the choice in `localStorage`; new visitors get their
browser language when available, otherwise the server default (`HLFS_LANGUAGE`,
`ru`).

Catalogs `static/locales/<code>.json` are discovered at runtime via
`GET /api/languages`. Each is a flat key/value map with `_meta`:

```json
{
  "_meta": {"code": "de", "name": "Deutsch", "english_name": "German", "dir": "ltr"},
  "files.empty_title": "Der Ordner ist leer",
  "upload.uploaded.one": "Die Datei wurde hochgeladen",
  "upload.uploaded.other": "{count} Dateien hochgeladen"
}
```

Keys are flat (`files.empty_title`) and `{placeholders}` are filled at runtime.
Plurals use `Intl.PluralRules` suffixes (`.one`, `.few`, `.many`, `.other`);
missing forms fall back to `.other`, then English. API errors are translated by
their stable `code`; the server's `error` text is only a fallback for scripts
and older clients.

To add a language, copy `en.json` to `<code>.json`, translate the values, set
`_meta` and restart. No code changes are needed: the language appears in the
switcher, and `HLFS_LANGUAGE=<code>` makes it the server message language.
Keep the same keys as `en.json` — the tests enforce parity.

## systemd (Linux)

The installer creates an unprivileged `hlfs` user, writes
`/etc/hlfs/hlfs.env`, installs a hardened unit and starts the service. Default
paths: app `/opt/hlfs`, config `/etc/hlfs`, state `/var/lib/hlfs`, storage
`/srv/files`, port `80`, login/password `admin`/`admin`.

```bash
git clone https://github.com/<owner>/hlfs.git && cd hlfs
sudo ./install.sh
```

Options: `--port`, `--storage`, `--login`, `--password`, `--user`/`--group`,
`--app-dir`/`--config-dir`/`--data-dir`, `--force` (rebuild `hlfs.env`) and
`--no-start`. Re-running keeps the existing `hlfs.env` unless `--force` is set.

```bash
systemctl status hlfs
journalctl -u hlfs -f
sudo ./uninstall.sh            # keep config and data
sudo ./uninstall.sh --purge    # remove config and data too
```

The uninstaller never deletes the files directory. For a manual install, copy
`server.py` and `static/` to `/opt/hlfs`, `hlfs.env.example` to
`/etc/hlfs/hlfs.env` and `hlfs.service` to `/etc/systemd/system/`, create the
`hlfs` user and the directories from the unit, then run `systemctl
daemon-reload && systemctl enable --now hlfs`.

## Docker

### Prebuilt image

```bash
docker compose -f docker-compose.hub.yml up -d
```

This runs `artyvr/hlfs:latest` on <http://localhost:8080> with data in the
`hlfs-files` and `hlfs-state` volumes. Edit the file to change the password,
port or other settings; update with:

```bash
docker compose -f docker-compose.hub.yml pull && docker compose -f docker-compose.hub.yml up -d
```

### Local build

```bash
cp .env.example .env          # port and credentials
docker compose up -d --build
```

State lives in `hlfs-files` (`/data`, shared files) and `hlfs-state` (`/state`,
database, signing key, legacy settings). Override values in `.env` or inline:

```bash
HLFS_PASSWORD='change-me' HLFS_PORT=9090 docker compose up -d --build
```

```bash
docker compose logs -f        # follow logs
docker compose down           # stop, keep data
docker compose down -v        # stop and delete volumes
```

For host directories instead of volumes:

```bash
mkdir -p files state && sudo chown -R 10001:10001 files state
docker compose -f docker-compose.bind.yml up -d --build
```

`HLFS_FILES_DIR`, `HLFS_STATE_DIR`, `HLFS_UID` and `HLFS_GID` in `.env` point the
stack at other paths or owners; rebuild after changing the ids.

### Without Compose

```bash
docker build -t hlfs:local .
docker run -d --name hlfs -p 8080:8080 \
  -e HLFS_PASSWORD='change-me' \
  -v hlfs-files:/data -v hlfs-state:/state hlfs:local
```

Replace the two `-v` flags with `-v "$PWD/files:/data" -v "$PWD/state:/state"`
for host directories; if your user owns them, build with
`--build-arg HLFS_UID="$(id -u)" --build-arg HLFS_GID="$(id -g)"`. The image
ships with a `HEALTHCHECK` for `/healthz`, runs unprivileged and stops cleanly
on `docker stop`; the Compose stacks also drop all capabilities (`cap_drop: ALL`).

### Publishing

Tagged releases (`v*.*.*`) and manual runs of **Publish Docker image** build
`linux/amd64` and `linux/arm64` images and push `<DOCKERHUB_USERNAME>/hlfs` to
Docker Hub with `latest`, semver and `sha-*` tags. Set the repository variable
`DOCKERHUB_USERNAME` and the secret `DOCKERHUB_TOKEN`.

## Data and backups

State is in SQLite (`HLFS_DB_FILE`): `app_settings` (active folder, migration
marker), `users` (PBKDF2-SHA256 hashes with per-user salt) and
`admin_credentials` (admin hash). On first start hlfs imports the legacy JSON
(`HLFS_SETTINGS_FILE`) once, after which the file can be archived.

Back up the database **and** the signing key together: the key is not needed to
restore passwords, but existing sessions need it. Stop the service or use the
online copy below before copying database files by hand — WAL keeps recent
changes in `hlfs.sqlite3-wal`.

```bash
sudo install -d -m 700 /var/backups/hlfs
sudo python3 - <<'PY'
import sqlite3
src = sqlite3.connect('/var/lib/hlfs/hlfs.sqlite3')
dst = sqlite3.connect('/var/backups/hlfs/hlfs.sqlite3')
src.backup(dst)
PY
sudo cp -a /var/lib/hlfs/secret.key /var/backups/hlfs/
```

## Security

- Default credentials are `admin` / `admin` — change the password immediately.
- hlfs speaks plain HTTP; put it behind an HTTPS reverse proxy if exposed to
  untrusted networks.
- Run unprivileged (the installer does) and keep the database, key and env file
  at `0600`.
- Point `HLFS_ROOT` only at the directory you intend to share.
- Report vulnerabilities via [SECURITY.md](SECURITY.md).

## HTTP API

The UI is a static client over a small JSON API. Paths are relative to
`HLFS_ROOT`; uploaded content is served under a sandbox CSP.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Liveness probe |
| `GET` | `/api/languages` | UI languages and server default |
| `GET` | `/api/session` | Session and role |
| `GET` | `/api/list?path=` | Folder listing, counts, disk usage |
| `GET` | `/api/raw?path=`, `/api/text?path=` | Raw file / text preview |
| `GET` | `/api/download?path=` | Single file download |
| `GET` | `/api/archive?path=` | Folder/selection ZIP |
| `POST` | `/api/login`, `/api/logout` | Session management |
| `POST` | `/api/password` | Change own password |
| `POST` | `/api/upload?path=` | Multipart upload |
| `POST` | `/api/mkdir`, `/api/rename`, `/api/copy`, `/api/move`, `/api/delete` | File operations |
| `POST` | `/api/extract`, `/api/compress` | Archive operations |
| `GET`/`POST` | `/api/users` | Users; add, reset or delete (admin) |
| `GET`/`POST` | `/api/settings` | Read/change active folder (admin) |
| `GET` | `/api/settings/browse?path=` | Folder picker (admin) |

Authentication is a signed `hlfs_session` cookie; mutating requests check
`Origin`. Login attempts are rate limited per client address.

## Project layout

```
server.py                   server, API, auth, SQLite state
static/                     vanilla HTML/CSS/JS client
  index.html, app.js        markup and UI logic
  style.css, theme.js       themes and early theme bootstrap
  i18n.js, locales/         translations and language switcher
  favicon.svg               icon
test_hlfs.py                backend end-to-end tests
hlfs.service, contrib/      systemd unit and installer template
install.sh, uninstall.sh    install and remove
Dockerfile                  image (configurable UID/GID)
docker-compose*.yml         local build, host dirs, Docker Hub image
.github/workflows/          CI and image publishing
.env.example                Compose configuration template
hlfs.env.example            systemd configuration template
docs/                       README screenshots
```

## Tests

```bash
python3 -m py_compile server.py test_hlfs.py
python3 test_hlfs.py
```

`test_hlfs.py` covers browsing, auth, transfers, archives, bulk actions, users,
passwords, JSON→SQLite migration, the language API, catalog parity and i18n
markup. It starts its own server in a temporary directory. CI runs it on
Python 3.11–3.13, checks shell scripts and smoke-tests the Docker image.

## Troubleshooting

- **Service will not start** — `journalctl -u hlfs -n 50`; check access to
  `HLFS_ROOT` and the directories of `HLFS_DB_FILE` / `HLFS_SECRET_FILE`.
- **Upload denied** — the storage directory must be writable by the service
  user.
- **Port 80 busy** — reinstall with `--port 8080`.
- **Admin password lost** — stop the service, back up the database, delete the
  row with `sqlite3 /var/lib/hlfs/hlfs.sqlite3 "DELETE FROM admin_credentials;"`
  and start hlfs with a new `HLFS_PASSWORD`. Or reset it from another admin
  account in the UI.
- **UI changes not visible** — static assets are cached; hard-refresh the page.

## License

MIT — see [LICENSE](LICENSE).
