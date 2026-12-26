#!/usr/bin/env bash
# Create one compressed MySQL/MariaDB backup without putting a password in
# this script or the cron command. Configure credentials in $HOME/.my.cnf.
set -Eeuo pipefail
umask 077

PATH="/usr/local/bin:/usr/bin:/bin:${PATH:-}"
export PATH

DB_NAME="${DB_NAME:-swisiuoy_swiss_side_db}"
MYSQL_DEFAULTS_FILE="${MYSQL_DEFAULTS_FILE:-$HOME/.my.cnf}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/backups/swiss-side}"

if [[ ! "$DB_NAME" =~ ^[A-Za-z0-9_]+$ ]]; then
  echo "DB_NAME must contain only letters, numbers, and underscores." >&2
  exit 2
fi

if [[ ! -r "$MYSQL_DEFAULTS_FILE" ]]; then
  echo "Database credentials file is missing or unreadable: $MYSQL_DEFAULTS_FILE" >&2
  echo "Create it with a [client] section; do not put a password in this script or cron." >&2
  exit 2
fi

# Keep the credentials file private when the script is run from cPanel cron.
chmod 600 "$MYSQL_DEFAULTS_FILE"

if command -v mariadb-dump >/dev/null 2>&1; then
  DUMP_BIN="$(command -v mariadb-dump)"
elif command -v mysqldump >/dev/null 2>&1; then
  DUMP_BIN="$(command -v mysqldump)"
else
  echo "Neither mariadb-dump nor mysqldump is available on this host." >&2
  exit 127
fi

if ! command -v gzip >/dev/null 2>&1; then
  echo "gzip is not available on this host." >&2
  exit 127
fi

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
FINAL_FILE="$BACKUP_DIR/${DB_NAME}_${STAMP}.sql.gz"
TEMP_FILE="$(mktemp "$BACKUP_DIR/.${DB_NAME}.XXXXXX.tmp")"
trap 'rm -f "$TEMP_FILE"' EXIT

echo "Creating database backup: $DB_NAME"
"$DUMP_BIN" \
  --defaults-extra-file="$MYSQL_DEFAULTS_FILE" \
  --single-transaction \
  --quick \
  --routines \
  --triggers \
  --events \
  "$DB_NAME" | gzip -c > "$TEMP_FILE"

gzip -t "$TEMP_FILE"
mv -- "$TEMP_FILE" "$FINAL_FILE"
chmod 600 "$FINAL_FILE"
trap - EXIT

echo "Backup created and compressed: $FINAL_FILE"
