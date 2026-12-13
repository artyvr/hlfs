#!/usr/bin/env bash
#
# Remove an hlfs systemd installation created by install.sh.
#
# By default this stops/disables the service and deletes the application and
# systemd unit. Configuration and data are kept. Pass --purge to also remove
# the configuration directory and the database/signing key.
#
# The files directory (HLFS_STORAGE_DIR) is never deleted automatically.
#
set -euo pipefail

SERVICE_NAME="${HLFS_SERVICE_NAME:-hlfs}"
APP_DIR="${HLFS_APP_DIR:-/opt/hlfs}"
CONFIG_DIR="${HLFS_CONFIG_DIR:-/etc/hlfs}"
DATA_DIR="${HLFS_DATA_DIR:-/var/lib/hlfs}"
STORAGE_DIR="${HLFS_STORAGE_DIR:-${HLFS_ROOT:-/srv/files}}"
PURGE=0

info() { printf '  %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Remove an hlfs systemd installation.

Usage: sudo ./uninstall.sh [--purge] [OPTIONS]

Options:
  --purge            also remove configuration, database and signing key
  --app-dir DIR      application directory            (default: /opt/hlfs)
  --config-dir DIR   configuration directory          (default: /etc/hlfs)
  --data-dir DIR     database and signing key dir     (default: /var/lib/hlfs)
  --storage DIR      files directory (never deleted)  (default: /srv/files)
  --service NAME     systemd unit name                (default: hlfs)
  -h, --help         show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --purge)       PURGE=1; shift ;;
    --app-dir)     APP_DIR="${2:?missing value}"; shift 2 ;;
    --config-dir)  CONFIG_DIR="${2:?missing value}"; shift 2 ;;
    --data-dir)    DATA_DIR="${2:?missing value}"; shift 2 ;;
    --storage)     STORAGE_DIR="${2:?missing value}"; shift 2 ;;
    --service)     SERVICE_NAME="${2:?missing value}"; shift 2 ;;
    -h|--help)     usage; exit 0 ;;
    *)             die "unknown argument: $1 (try --help)" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "run as root (sudo ./uninstall.sh)"

case "$SERVICE_NAME" in
  ''|*[!A-Za-z0-9_.@-]*) die "invalid service name: $SERVICE_NAME" ;;
esac
for dir in "$APP_DIR" "$CONFIG_DIR" "$DATA_DIR" "$STORAGE_DIR"; do
  case "$dir" in
    /*) ;;
    *) die "paths must be absolute: $dir" ;;
  esac
  [ "$dir" != "/" ] || die "refusing to remove /"
done

if systemctl list-unit-files "$SERVICE_NAME.service" >/dev/null 2>&1; then
  systemctl disable --now "$SERVICE_NAME" >/dev/null 2>&1 || true
  info "stopped and disabled $SERVICE_NAME"
fi
rm -f "/etc/systemd/system/$SERVICE_NAME.service"
systemctl daemon-reload
info "removed systemd unit"

rm -rf "$APP_DIR"
info "removed application directory $APP_DIR"

if [ "$PURGE" -eq 1 ]; then
  rm -rf "$CONFIG_DIR" "$DATA_DIR"
  info "removed configuration and data directories"
else
  info "kept configuration ($CONFIG_DIR) and data ($DATA_DIR)"
  info "run with --purge to remove them"
fi

if [ -d "$STORAGE_DIR" ]; then
  info "kept files directory $STORAGE_DIR"
fi

cat <<EOF

hlfs was uninstalled. The service user and group were left in place.
EOF
