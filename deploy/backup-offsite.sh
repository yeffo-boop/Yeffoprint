#!/usr/bin/env bash
#
# Nightly off-site backup to Backblaze B2 (via rclone). Run from cron,
# see docs/backup-setup.md.
#
# What it sends:
#   - the WordPress database (gzipped SQL dump), one file per night
#   - wp-content/uploads, mirrored; files that change or get deleted
#     are moved into a dated "changed/" folder instead of being lost
# Anything older than KEEP_DAYS is removed from the bucket.
#
# What it deliberately does NOT send: wp-config.php and the YeffoHealth
# tracker master key. The tracker key must never sit next to the
# database backups (docs/dose-tracker.md), so keep a copy of both in a
# password manager instead. The theme and plugin code are in GitHub.
#
# Settings live in /etc/yeffoprint-backup.conf (see docs/backup-setup.md).

set -euo pipefail

CONF="${YEFFOPRINT_BACKUP_CONF:-/etc/yeffoprint-backup.conf}"
# shellcheck source=/dev/null
[ -r "$CONF" ] && . "$CONF"

: "${WP_PATH:?set WP_PATH (folder with wp-config.php) in $CONF}"
: "${REMOTE:?set REMOTE (e.g. b2:yeffodesign-backups/yeffodesign) in $CONF}"
KEEP_DAYS="${KEEP_DAYS:-30}"
PING_URL="${PING_URL:-}"   # optional healthchecks.io URL: emails you if a night is missed or fails
WORK="${WORK_DIR:-/var/tmp/yeffoprint-backup}"

umask 077
stamp="$(date +%Y-%m-%d_%H%M)"
day="$(date +%Y-%m-%d)"

fail() {
	echo "$(date -Iseconds) backup FAILED: $*" >&2
	[ -n "$PING_URL" ] && curl -fsS -m 10 --retry 3 "$PING_URL/fail" >/dev/null || true
	exit 1
}
trap 'fail "line $LINENO"' ERR

[ -n "$PING_URL" ] && curl -fsS -m 10 --retry 3 "$PING_URL/start" >/dev/null || true

mkdir -p "$WORK"
chmod 700 "$WORK"
dump="$WORK/db-$stamp.sql.gz"

# ---- 1. Database ---------------------------------------------------------
cfg="$WP_PATH/wp-config.php"
[ -r "$cfg" ] || fail "can't read $cfg"
val() { sed -n "s/^[[:space:]]*define([[:space:]]*['\"]$1['\"][[:space:]]*,[[:space:]]*['\"]\(.*\)['\"][[:space:]]*);.*/\1/p" "$cfg" | head -1; }
DB_NAME="$(val DB_NAME)"; DB_USER="$(val DB_USER)"; DB_PASSWORD="$(val DB_PASSWORD)"; DB_HOST="$(val DB_HOST)"
[ -n "$DB_NAME" ] || fail "DB_NAME not found in wp-config.php"

host="${DB_HOST:-localhost}"; port=""; sock=""
case "$host" in
	*:/*) sock="${host#*:}"; host="${host%%:*}" ;;
	*:*)  port="${host#*:}"; host="${host%%:*}" ;;
esac

mycnf="$WORK/my.cnf"
{
	echo "[client]"
	echo "user=$DB_USER"
	echo "password=\"$DB_PASSWORD\""
	echo "host=$host"
	[ -n "$port" ] && echo "port=$port"
	[ -n "$sock" ] && echo "socket=$sock"
} > "$mycnf"

dumper="$(command -v mariadb-dump || command -v mysqldump)" || fail "mysqldump not installed"
"$dumper" --defaults-extra-file="$mycnf" --single-transaction --quick --routines --triggers --no-tablespaces \
	--default-character-set=utf8mb4 "$DB_NAME" | gzip -6 > "$dump"
rm -f "$mycnf"
gzip -t "$dump"
[ "$(stat -c %s "$dump")" -gt 10000 ] || fail "database dump is suspiciously small"

rclone copy "$dump" "$REMOTE/database/" --b2-hard-delete
rm -f "$dump"

# ---- 2. Uploads ----------------------------------------------------------
uploads="$WP_PATH/wp-content/uploads"
[ -d "$uploads" ] || fail "no uploads folder at $uploads"
rclone sync "$uploads" "$REMOTE/uploads/current" \
	--backup-dir "$REMOTE/uploads/changed/$day" \
	--exclude "cache/**" --exclude "*.log" \
	--transfers 8 --fast-list --b2-hard-delete

# ---- 3. Keep KEEP_DAYS days ----------------------------------------------
# Go by the date in the name, not file times: an old upload that was
# deleted today keeps its old file time and must still be kept KEEP_DAYS.
cutoff="$(date -d "-${KEEP_DAYS} days" +%Y-%m-%d)"
rclone lsf "$REMOTE/database/" --files-only | while read -r f; do
	d="${f#db-}"; d="${d:0:10}"
	if [[ "$d" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ && "$d" < "$cutoff" ]]; then
		rclone deletefile "$REMOTE/database/$f" --b2-hard-delete
	fi
done
rclone lsf "$REMOTE/uploads/changed/" --dirs-only 2>/dev/null | while read -r d; do
	d="${d%/}"
	if [[ "$d" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ && "$d" < "$cutoff" ]]; then
		rclone purge "$REMOTE/uploads/changed/$d" --b2-hard-delete
	fi
done

echo "$(date -Iseconds) backup ok ($stamp)"
[ -n "$PING_URL" ] && curl -fsS -m 10 --retry 3 "$PING_URL" >/dev/null || true
