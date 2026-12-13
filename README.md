# hlfs — HTTP/home local file server

hlfs (HTTP/home local file server) is a self-hosted file browser and upload
server with a modern dark/light UI. It runs on the Python standard library
alone, stores its state in SQLite and is small enough to read in an afternoon.

**English** · [Русский](README.ru.md)

![hlfs file browser](docs/preview-dark.png)

## Features

**Browsing and downloads**
- Folder tree, breadcrumbs and an editable path bar.
- Grid and list views, sorting, search and hidden-file toggle.
- Range requests for media seeking and resumable downloads.
- Download single files, folders or a selection as a ZIP archive built on the
  fly.
- Inline previews for images, video, audio, PDF and text.

**Uploads and file management** (signed-in users)
- Drag & drop or button uploads streamed to disk with per-file progress.
- Create folders, rename, copy, cut/paste, bulk delete.
- Compress selected files/folders into ZIP, extract ZIP/TAR archives.
- Safe path handling, collision suffixes and zip-slip protection.

**Accounts and administration**
- Guests can be limited to read-only browsing while users can modify files.
- Admin can switch the active storage folder and manage accounts.
- Every user can change their own password; admins can reset user passwords.
- Password policy, login rate limiting and HMAC-signed session cookies.
- Russian and English interface, switchable in the header and remembered per
  browser; a new language is one JSON file in `static/locales/`.

**Operations**
- SQLite state (WAL mode) with automatic one-time import of legacy JSON state.
- Zero third-party runtime dependencies; single process, systemd-ready.
- Optional Docker image and Compose stacks (named volumes or host directories).
- Backend test suite using only the standard library and `http.client`.

## Requirements

- Python **3.11+** (tested on 3.13, Debian/Ubuntu).
- `docker` / `docker compose` for container installs (or Podman with the
  Docker CLI).
- Linux for the systemd installer; the server itself runs anywhere Python does.
- No `pip install` step — the runtime uses the standard library only.

## Installation methods

| Method | Best for | Files / state live in |
| --- | --- | --- |
| `docker compose up -d --build` | Most container hosts | named volumes |
| `docker compose -f docker-compose.hub.yml up -d` | Ready Docker Hub image, no local build | named volumes |
| `docker compose -f docker-compose.bind.yml up -d --build` | All data in host directories | `./files`, `./state` |
| `docker build` + `docker run` | Manual container control | volumes or bind mounts |
| `sudo ./install.sh` | A clean Linux server, no Docker | `/srv/files`, `/var/lib/hlfs` |
| `python3 server.py` | Local testing and development | paths you choose |

Every method runs the same `server.py` and stores users, the admin password and
settings in a SQLite database. Pick whichever fits the host.

## Quick start (no install)

```bash
git clone https://github.com/<owner>/hlfs.git
cd hlfs

HLFS_ROOT=./files \
HLFS_PASSWORD=secret \
HLFS_PORT=8080 \
HLFS_DB_FILE=./data/hlfs.sqlite3 \
HLFS_SECRET_FILE=./data/secret.key \
python3 server.py
```

Open <http://localhost:8080> and sign in as `admin` / `secret`.
`HLFS_ROOT` is created automatically. The same is available as `make run`.

> The default admin password is `admin`. Change it in the UI after the first
> login; it is stored as a PBKDF2 hash in the database.

## Configuration

All options are environment variables:

| Variable | Server default | Description |
| --- | --- | --- |
| `HLFS_ROOT` | `/srv/files` | Directory exposed by the file server |
| `HLFS_HOST` | `0.0.0.0` | Listen address |
| `HLFS_PORT` | `8080` | Listen port |
| `HLFS_USER` | `admin` | Administrator login name |
| `HLFS_PASSWORD` | `admin` | Initial admin password (used only to bootstrap the account) |
| `HLFS_SESSION_DAYS` | `7` | Session cookie lifetime |
| `HLFS_MAX_UPLOAD` | `2147483648` | Maximum request body in bytes (2 GiB) |
| `HLFS_SITE_NAME` | `hlfs` | Site name exposed by the settings API (not shown by the bundled UI) |
| `HLFS_SHOW_HIDDEN` | `0` | Set to `1` to show dot-files |
| `HLFS_LANGUAGE` | `ru` | Default language for server-side messages (API errors); must match a catalog in `static/locales/` |
| `HLFS_DB_FILE` | `HLFS_SETTINGS_FILE` with `.sqlite3` | SQLite database with users, admin password and settings |
| `HLFS_SECRET_FILE` | `/var/lib/hlfs/secret.key` | Key used to sign session cookies |
| `HLFS_SETTINGS_FILE` | `/var/lib/hlfs/settings.json` | Legacy JSON state, imported once on first start |

`HLFS_PASSWORD` only creates the admin account when no password is stored yet.
After that the database value wins, so changing the variable does not change an
existing password. Use the UI (or reset the database) instead.

> The server itself and the Compose stack default to port `8080`. The systemd
> installer and `hlfs.env.example` default to port `80`, which the unit can bind
> through `CAP_NET_BIND_SERVICE`.

## Interface languages

The bundled interface ships with Russian (primary) and English. The language
button in the header switches instantly and the choice is remembered in
`localStorage`; a first-time visitor gets their browser language when it is
available, otherwise the server default (`HLFS_LANGUAGE`, `ru`).

Translations live in `static/locales/<code>.json` and are discovered at runtime
through `GET /api/languages`. Each file is a flat key/value catalog with a
`_meta` block:

```json
{
  "_meta": {
    "code": "de",
    "name": "Deutsch",
    "english_name": "German",
    "dir": "ltr"
  },
  "files.empty_title": "Der Ordner ist leer",
  "files.today": "Heute, {time}",
  "upload.uploaded.one": "Die Datei wurde hochgeladen",
  "upload.uploaded.other": "{count} Dateien hochgeladen"
}
```

- Keys are flat (`files.empty_title`) and `{placeholders}` are filled at runtime.
- Plurals use `Intl.PluralRules` suffixes: `upload.uploaded.one`, `.few`,
  `.many`, `.other`. Provide the forms your language needs; missing forms fall
  back to `.other`, then to English.
- The UI translates API errors by their stable `code`; the server's own
  `error` text (in `HLFS_LANGUAGE`) is only a fallback for scripts and older
  clients.

To add a language, copy `static/locales/en.json`, rename it to the language code
(for example `de.json`), translate the values, set `_meta`, and restart the
server. No code changes are needed — the language appears in the switcher, and
setting `HLFS_LANGUAGE` to its code makes the server answer with it. Keep the
same keys as `en.json`; the test suite checks that all catalogs stay in sync.

## Clean server install (Linux + systemd)

The installer works on any systemd distribution and does not assume fixed
paths. It creates an unprivileged `hlfs` user, writes `/etc/hlfs/hlfs.env`,
installs a hardened unit and starts the service. Run it from a checkout of this
repository:

```bash
git clone https://github.com/<owner>/hlfs.git
cd hlfs
sudo ./install.sh
```

Defaults: app in `/opt/hlfs`, config in `/etc/hlfs`, database and key in
`/var/lib/hlfs`, storage in `/srv/files`, port `80`, login `admin`, password
`admin`.

A custom layout is one command away:

```bash
sudo ./install.sh \
  --port 8080 \
  --storage /srv/share \
  --login admin \
  --password 'change-me'
```

Useful options:

| Option | Meaning |
| --- | --- |
| `--user`, `--group` | Service account (default `hlfs`) |
| `--app-dir`, `--config-dir`, `--data-dir` | Installation paths |
| `--storage` | Directory exposed by the server |
| `--host`, `--port` | Listen address and port |
| `--login`, `--password` | Initial admin credentials |
| `--force` | Regenerate `hlfs.env` (a timestamped backup is kept) |
| `--no-start` | Install and enable without starting |

Re-running the installer upgrades the application files and the unit while
keeping an existing `hlfs.env` unless `--force` is given.

```bash
systemctl status hlfs
journalctl -u hlfs -f
sudo ./uninstall.sh            # keep config and data
sudo ./uninstall.sh --purge    # also remove config and data
```

The files directory is never deleted by the uninstaller.

### Manual install

If you prefer not to use the script, copy `server.py` and `static/` to
`/opt/hlfs`, copy `hlfs.env.example` to `/etc/hlfs/hlfs.env`, adjust it, install
`hlfs.service` to `/etc/systemd/system/`, create the `hlfs` user and the
directories listed in the unit, then `systemctl daemon-reload` and
`systemctl enable --now hlfs`.

## Docker Compose (recommended for containers)

### Prebuilt image (Docker Hub)

To run the published image without building anything locally:

```bash
docker compose -f docker-compose.hub.yml up -d
```

It uses `artyvr/hlfs:latest`, serves <http://localhost:8080> and keeps data in
the same `hlfs-files` / `hlfs-state` volumes. Edit the file to change the admin
password, host port or other settings. Update later with:

```bash
docker compose -f docker-compose.hub.yml pull
docker compose -f docker-compose.hub.yml up -d
```

### Named volumes

```bash
cp .env.example .env        # optional: adjust the port and credentials
docker compose up -d --build
```

The UI is exposed on <http://localhost:8080>. State lives in the named volumes
`hlfs-files` (`/data`, files shown to visitors) and `hlfs-state` (`/state`,
database, signing key and legacy settings). Override values in `.env` or on the
command line:

```bash
HLFS_PASSWORD='change-me' HLFS_PORT=9090 docker compose up -d --build
```

```bash
docker compose logs -f      # follow logs
docker compose down         # stop, keep data
docker compose down -v      # stop and delete the named volumes
```

### Host directories (bind mounts)

To keep files and state in ordinary host directories, use the bind-mount stack:

```bash
mkdir -p files state
sudo chown -R 10001:10001 files state     # match HLFS_UID:HLFS_GID
docker compose -f docker-compose.bind.yml up -d --build
```

Point it at existing directories and a different user id through `.env`:

```dotenv
HLFS_FILES_DIR=/srv/share
HLFS_STATE_DIR=/var/lib/hlfs-container
HLFS_UID=1000
HLFS_GID=1000
```

The image is built with `HLFS_UID`/`HLFS_GID` (default `10001`), so rebuild after
changing them. The host directories must be writable by that id.

## Docker (without Compose)

```bash
docker build -t hlfs:local .

docker run -d --name hlfs \
  -p 8080:8080 \
  -e HLFS_PASSWORD='change-me' \
  -v hlfs-files:/data -v hlfs-state:/state \
  hlfs:local
```

With host directories instead of volumes:

```bash
mkdir -p files state
sudo chown -R 10001:10001 files state
docker run -d --name hlfs \
  -p 8080:8080 \
  -e HLFS_PASSWORD='change-me' \
  -v "$PWD/files:/data" -v "$PWD/state:/state" \
  hlfs:local
```

If your host user owns the directories, build the image with matching ids:

```bash
docker build --build-arg HLFS_UID="$(id -u)" --build-arg HLFS_GID="$(id -g)" \
  -t hlfs:local .
```

The container exposes `/healthz` via `HEALTHCHECK`, runs as an unprivileged user
with all capabilities dropped, and shuts down cleanly on `docker stop`.

### Publishing images

Tagged releases (`v*.*.*`) and manual runs of the **Publish Docker image**
workflow build `linux/amd64` and `linux/arm64` images and push them to Docker
Hub. Set the repository variable `DOCKERHUB_USERNAME` and the secret
`DOCKERHUB_TOKEN`; the image is published as `<DOCKERHUB_USERNAME>/hlfs` with
`latest`, semver and `sha-*` tags.

## Data, migration and backups

State is stored in SQLite (`HLFS_DB_FILE`):

- `app_settings` — active folder, schema version and migration marker;
- `users` — user password hashes (PBKDF2-SHA256, per-user salt);
- `admin_credentials` — the admin password hash.

On the first start hlfs imports the old JSON file (`HLFS_SETTINGS_FILE`): users,
admin password and active folder. A `legacy_imported` marker makes the import
run only once, so the JSON file can be archived afterwards.

Back up the database **and** the signing key together. The key is not needed to
restore passwords, but it is needed for existing session cookies.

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

Stop the service or use the online backup above before copying the database
files by hand; WAL mode keeps recent changes in `hlfs.sqlite3-wal`.

## Security

- The default credentials are `admin` / `admin` — change the password right
  away.
- hlfs speaks plain HTTP. Put it behind an HTTPS reverse proxy if it is exposed
  to untrusted networks.
- Run it as an unprivileged user (the installer does) and keep the database,
  signing key and env file at `0600`.
- Point `HLFS_ROOT` only at the directory you intend to share.
- See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## HTTP API

The UI is a static client over a small JSON API. Paths are relative to
`HLFS_ROOT`; uploaded content is served with a sandbox CSP.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Liveness probe |
| `GET` | `/api/languages` | Available interface languages and the server default |
| `GET` | `/api/session` | Current session and role |
| `GET` | `/api/list?path=` | Folder listing, counts and disk usage |
| `GET` | `/api/raw?path=` / `/api/text?path=` | Raw file / text preview |
| `GET` | `/api/download?path=` | Single file download |
| `GET` | `/api/archive?path=` | Folder/selection ZIP download |
| `POST` | `/api/login`, `/api/logout` | Session management |
| `POST` | `/api/password` | Change own password |
| `POST` | `/api/upload?path=` | Multipart upload |
| `POST` | `/api/mkdir`, `/api/rename`, `/api/copy`, `/api/move`, `/api/delete` | File operations |
| `POST` | `/api/extract`, `/api/compress` | Archive operations |
| `GET`/`POST` | `/api/users` | List users; add, reset or delete a user (admin) |
| `GET`/`POST` | `/api/settings` | Read or change the active folder (admin) |
| `GET` | `/api/settings/browse?path=` | Folder picker (admin) |

Authentication is a signed `hlfs_session` cookie; mutating requests check the
`Origin` header. Login attempts are rate limited per client address.

## Project layout

```
server.py                   HTTP server, API, auth, SQLite state
static/                     vanilla HTML/CSS/JS client
  index.html                page and SVG sprite
  app.js                    UI logic
  style.css                 themes and layout
  i18n.js                   locale loading, formatting and the language switcher
  locales/                  one JSON catalog per interface language (ru, en)
  theme.js                  early theme bootstrap
  favicon.svg
test_hlfs.py                backend end-to-end tests
hlfs.service                default systemd unit (standard paths)
hlfs.env.example            systemd configuration template
contrib/hlfs.service.in     unit template used by install.sh
install.sh / uninstall.sh   systemd installer and remover
Dockerfile                  container image (configurable UID/GID)
docker-compose.yml          Compose stack with named volumes
docker-compose.bind.yml     Compose stack with host directories
docker-compose.hub.yml      Compose stack using the Docker Hub image
.github/workflows/          CI and Docker Hub publishing
.env.example                Compose configuration template
docs/                       README screenshots
```

## Tests

```bash
python3 -m py_compile server.py test_hlfs.py
python3 test_hlfs.py
```

`test_hlfs.py` covers browsing, auth, uploads, downloads, archive operations,
bulk actions, user management, password changes and the JSON→SQLite migration.
It also checks the language API, catalog key parity and the static i18n keys.
It starts its own server on a temporary directory and does not touch real data.
The GitHub Actions workflow runs it on Python 3.11, 3.12 and 3.13, checks the
shell scripts and smoke-tests the Docker image.

## Troubleshooting

- **Service does not start** — `journalctl -u hlfs -n 50`; check that the
  service user can read `HLFS_ROOT` and write `HLFS_DATA_DIR`.
- **Permission denied on uploads** — the storage directory must be writable by
  the service user.
- **Port 80 already in use** — reinstall with `--port 8080` or stop the other
  service.
- **Forgot the admin password** — stop the service, back up the database, then
  set a new bootstrap password and delete the row:
  `sqlite3 /var/lib/hlfs/hlfs.sqlite3 "DELETE FROM admin_credentials;"` and
  start hlfs with `HLFS_PASSWORD=...`. Alternatively change the password hash via
  the UI from another admin account.
- **UI changes are not visible** — static assets are cached; hard-refresh the
  page.

## License

MIT — see [LICENSE](LICENSE).
