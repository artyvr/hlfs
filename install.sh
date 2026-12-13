#!/usr/bin/env bash
#
# hlfs installer for systemd-based Linux hosts.
#
# Installs the application, creates an unprivileged service user, writes a
# configuration file and a systemd unit, then enables and starts the service.
#
# Every path can be overridden, either through environment variables or flags:
#
#   sudo ./install.sh --port 8080 --storage /srv/files --password 'change-me'
#
# Environment overrides:
#   HLFS_SERVICE_USER  system user that runs the service      (default: hlfs)
#   HLFS_SERVICE_GROUP system group                           (default: same)
#   HLFS_APP_DIR       application files                      (default: /opt/hlfs)
#   HLFS_CONFIG_DIR    configuration directory                (default: /etc/hlfs)
#   HLFS_DATA_DIR      database and signing key               (default: /var/lib/hlfs)
#   HLFS_STORAGE_DIR   exposed files directory                (default: /srv/files)
#   HLFS_LOGIN_USER    administrator login name               (default: admin)
#   HLFS_PASSWORD      initial administrator password         (default: admin)
#   HLFS_HOST          listen address                         (default: 0.0.0.0)
#   HLFS_PORT          listen port                            (default: 80)
#
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SERVICE_NAME="${HLFS_SERVICE_NAME:-hlfs}"
SERVICE_USER="${HLFS_SERVICE_USER:-hlfs}"
SERVICE_GROUP="${HLFS_SERVICE_GROUP:-$SERVICE_USER}"
APP_DIR="${HLFS_APP_DIR:-/opt/hlfs}"
CONFIG_DIR="${HLFS_CONFIG_DIR:-/etc/hlfs}"
DATA_DIR="${HLFS_DATA_DIR:-/var/lib/hlfs}"
STORAGE_DIR="${HLFS_STORAGE_DIR:-${HLFS_ROOT:-/srv/files}}"
LOGIN_USER="${HLFS_LOGIN_USER:-${HLFS_USER:-admin}}"
ADMIN_PASSWORD="${HLFS_PASSWORD:-admin}"
BIND_HOST="${HLFS_HOST:-0.0.0.0}"
PORT="${HLFS_PORT:-80}"
SESSION_DAYS="${HLFS_SESSION_DAYS:-7}"
MAX_UPLOAD="${HLFS_MAX_UPLOAD:-2147483648}"
SITE_NAME="${HLFS_SITE_NAME:-hlfs}"
SHOW_HIDDEN="${HLFS_SHOW_HIDDEN:-0}"
LANGUAGE="${HLFS_LANGUAGE:-ru}"
PYTHON="${HLFS_PYTHON:-$(command -v python3 || true)}"

FORCE=0
START=1

info() { printf '  %s\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
hlfs installer for systemd-based Linux hosts.

Installs the application, creates an unprivileged service user, writes a
configuration file and a systemd unit, then enables and starts the service.

Usage: sudo ./install.sh [OPTIONS]

Options:
  --user NAME        run the service as NAME          (--service-user)
  --group NAME       run the service with group NAME
  --app-dir DIR      application directory            (default: /opt/hlfs)
  --config-dir DIR   configuration directory          (default: /etc/hlfs)
  --data-dir DIR     database and signing key dir     (default: /var/lib/hlfs)
  --storage DIR      directory exposed by the server  (default: /srv/files)
  --login NAME       administrator login              (default: admin)
  --password PASS    initial administrator password   (default: admin)
  --host ADDR        listen address                   (default: 0.0.0.0)
  --port PORT        listen port                      (default: 80)
  --force            overwrite an existing hlfs.env (a backup is kept)
  --no-start         install and enable, but do not start the service
  -h, --help         show this help

Environment variables with the same meaning are also supported:
HLFS_SERVICE_USER, HLFS_SERVICE_GROUP, HLFS_APP_DIR, HLFS_CONFIG_DIR,
HLFS_DATA_DIR, HLFS_STORAGE_DIR, HLFS_LOGIN_USER, HLFS_PASSWORD, HLFS_HOST,
HLFS_PORT, HLFS_SESSION_DAYS, HLFS_MAX_UPLOAD, HLFS_SITE_NAME, HLFS_SHOW_HIDDEN,
HLFS_LANGUAGE.
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --user|--service-user) SERVICE_USER="${2:?missing value}"; SERVICE_GROUP="$SERVICE_USER"; shift 2 ;;
    --group)               SERVICE_GROUP="${2:?missing value}"; shift 2 ;;
    --app-dir)             APP_DIR="${2:?missing value}"; shift 2 ;;
    --config-dir)          CONFIG_DIR="${2:?missing value}"; shift 2 ;;
    --data-dir)            DATA_DIR="${2:?missing value}"; shift 2 ;;
    --storage)             STORAGE_DIR="${2:?missing value}"; shift 2 ;;
    --login|--login-user)  LOGIN_USER="${2:?missing value}"; shift 2 ;;
    --password)            ADMIN_PASSWORD="${2:?missing value}"; shift 2 ;;
    --host)                BIND_HOST="${2:?missing value}"; shift 2 ;;
    --port)                PORT="${2:?missing value}"; shift 2 ;;
    --force)               FORCE=1; shift ;;
    --no-start)            START=0; shift ;;
    -h|--help)             usage; exit 0 ;;
    *)                     die "unknown argument: $1 (try --help)" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "run as root (sudo ./install.sh)"
[ -n "$PYTHON" ] && [ -x "$PYTHON" ] || die "python3 was not found"
"$PYTHON" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)' \
  || die "Python 3.11 or newer is required"
[ -f "$SCRIPT_DIR/server.py" ] || die "server.py not found next to install.sh"
[ -d "$SCRIPT_DIR/static" ] || die "static/ not found next to install.sh"
[ -f "$SCRIPT_DIR/contrib/hlfs.service.in" ] || die "contrib/hlfs.service.in not found"

for value in "$SERVICE_NAME" "$SERVICE_USER" "$SERVICE_GROUP" "$APP_DIR" \
             "$CONFIG_DIR" "$DATA_DIR" "$STORAGE_DIR" "$LOGIN_USER"; do
  case "$value" in
    *$'\n'*|*'|'*|*'&'*|*'\'*)
      die "paths and names must not contain newlines, '|', '&' or '\\': $value" ;;
  esac
done
case "$SERVICE_NAME" in
  ''|*[!A-Za-z0-9_.@-]*) die "invalid service name: $SERVICE_NAME" ;;
esac
for dir in "$APP_DIR" "$CONFIG_DIR" "$DATA_DIR" "$STORAGE_DIR"; do
  case "$dir" in
    /*) ;;
    *) die "paths must be absolute: $dir" ;;
  esac
  [ "$dir" != "/" ] || die "refusing to use / as an installation path"
done
case "$PORT" in
  ''|*[!0-9]*) die "invalid port: $PORT" ;;
esac
[ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || die "port out of range: $PORT"

printf 'Installing hlfs\n'
info "service:  $SERVICE_NAME ($SERVICE_USER:$SERVICE_GROUP)"
info "app:      $APP_DIR"
info "config:   $CONFIG_DIR/hlfs.env"
info "state:    $DATA_DIR"
info "storage:  $STORAGE_DIR"
info "listen:   $BIND_HOST:$PORT"

# --- service account -------------------------------------------------------
if ! getent group "$SERVICE_GROUP" >/dev/null 2>&1; then
  groupadd --system "$SERVICE_GROUP"
  info "created group $SERVICE_GROUP"
fi
if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
  useradd --system --gid "$SERVICE_GROUP" --home-dir "$STORAGE_DIR" \
    --no-create-home --shell /usr/sbin/nologin "$SERVICE_USER"
  info "created user $SERVICE_USER"
fi

# --- directories and application files -------------------------------------
install -d -m 755 "$APP_DIR"
install -d -m 755 "$APP_DIR/static"
install -d -o "$SERVICE_USER" -g "$SERVICE_GROUP" -m 755 "$STORAGE_DIR"
install -d -o "$SERVICE_USER" -g "$SERVICE_GROUP" -m 700 "$DATA_DIR"
install -d -o root -g "$SERVICE_GROUP" -m 750 "$CONFIG_DIR"

install -o root -g root -m 755 "$SCRIPT_DIR/server.py" "$APP_DIR/server.py"
rm -rf "$APP_DIR/static"
cp -a "$SCRIPT_DIR/static" "$APP_DIR/static"
chown -R root:root "$APP_DIR/static"
find "$APP_DIR/static" -type d -exec chmod 755 {} +
find "$APP_DIR/static" -type f -exec chmod 644 {} +

# --- configuration ---------------------------------------------------------
ENV_FILE="$CONFIG_DIR/hlfs.env"
env_value() {
  # Quote values for systemd's EnvironmentFile parser.
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  printf '"%s"' "$value"
}

if [ -e "$ENV_FILE" ] && [ "$FORCE" -eq 0 ]; then
  info "keeping existing $ENV_FILE (use --force to overwrite)"
else
  if [ -e "$ENV_FILE" ]; then
    backup="$ENV_FILE.bak-$(date +%Y%m%d-%H%M%S)"
    cp -a "$ENV_FILE" "$backup"
    info "backed up $ENV_FILE -> $backup"
  fi
  umask 077
  cat > "$ENV_FILE" <<EOF
# hlfs configuration (generated by install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ))
HLFS_ROOT=$(env_value "$STORAGE_DIR")
HLFS_HOST=$(env_value "$BIND_HOST")
HLFS_PORT=$PORT
HLFS_USER=$(env_value "$LOGIN_USER")
HLFS_PASSWORD=$(env_value "$ADMIN_PASSWORD")
HLFS_SESSION_DAYS=$SESSION_DAYS
HLFS_MAX_UPLOAD=$MAX_UPLOAD
HLFS_SITE_NAME=$(env_value "$SITE_NAME")
HLFS_SHOW_HIDDEN=$SHOW_HIDDEN
HLFS_LANGUAGE=$(env_value "$LANGUAGE")
HLFS_DB_FILE=$(env_value "$DATA_DIR/hlfs.sqlite3")
HLFS_SECRET_FILE=$(env_value "$DATA_DIR/secret.key")
HLFS_SETTINGS_FILE=$(env_value "$DATA_DIR/settings.json")
EOF
  chown root:root "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  info "wrote $ENV_FILE"
fi

# --- systemd unit ----------------------------------------------------------
UNIT_FILE="/etc/systemd/system/$SERVICE_NAME.service"
sed \
  -e "s|@HLFS_SERVICE_USER@|$SERVICE_USER|g" \
  -e "s|@HLFS_SERVICE_GROUP@|$SERVICE_GROUP|g" \
  -e "s|@HLFS_APP_DIR@|$APP_DIR|g" \
  -e "s|@HLFS_CONFIG_DIR@|$CONFIG_DIR|g" \
  -e "s|@HLFS_DATA_DIR@|$DATA_DIR|g" \
  -e "s|@HLFS_STORAGE_DIR@|$STORAGE_DIR|g" \
  -e "s|@HLFS_PYTHON@|$PYTHON|g" \
  "$SCRIPT_DIR/contrib/hlfs.service.in" > "$UNIT_FILE"
chmod 644 "$UNIT_FILE"
info "wrote $UNIT_FILE"

systemctl daemon-reload
systemctl enable "$SERVICE_NAME" >/dev/null 2>&1 || true

if [ "$START" -eq 1 ]; then
  systemctl restart "$SERVICE_NAME"
  sleep 1
  if systemctl is-active --quiet "$SERVICE_NAME"; then
    info "service is running"
  else
    warn "service did not stay active; inspect: journalctl -u $SERVICE_NAME -n 50"
  fi
else
  info "service enabled but not started (--no-start); run: systemctl start $SERVICE_NAME"
fi

cat <<EOF

hlfs is installed.

  URL:      http://<server-address>:$PORT/
  Login:    $LOGIN_USER
  Password: $( [ -e "$ENV_FILE" ] && [ "$FORCE" -eq 0 ] && echo '(existing hlfs.env)' || printf '%s' "$ADMIN_PASSWORD" )

  Config:   $ENV_FILE
  State:    $DATA_DIR
  Storage:  $STORAGE_DIR
  Logs:     journalctl -u $SERVICE_NAME -f

Change the default password after the first login. For access from untrusted
networks put hlfs behind an HTTPS reverse proxy.
EOF
