#!/bin/sh
# Daily PostgreSQL backup for Sekke.
#   sekke-backup.sh        -> install the cron schedule and run crond in the foreground
#   sekke-backup.sh run    -> take one backup now and prune old ones
# Connection settings come from the standard PG* environment variables.
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_KEEP="${BACKUP_KEEP:-30}"
BACKUP_CRON="${BACKUP_CRON:-0 0 * * *}"

run_backup() {
  ts="$(date -u +%Y%m%d-%H%M%S)"
  final="$BACKUP_DIR/sekke-$ts.dump"
  partial="$BACKUP_DIR/.sekke-$ts.dump.partial"
  echo "[backup] Starting backup to $final"
  if pg_dump --format=custom --no-owner --file="$partial"; then
    mv "$partial" "$final"
    echo "[backup] Backup completed ($(du -h "$final" | cut -f1))"
  else
    rm -f "$partial"
    echo "[backup] Backup FAILED" >&2
    return 1
  fi
  # Keep only the newest $BACKUP_KEEP backups.
  ls -1t "$BACKUP_DIR"/sekke-*.dump 2>/dev/null | tail -n +"$((BACKUP_KEEP + 1))" | while read -r old; do
    rm -f "$old"
    echo "[backup] Pruned $old"
  done
}

if [ "${1:-}" = "run" ]; then
  run_backup
  exit $?
fi

mkdir -p "$BACKUP_DIR"
# crond jobs do not inherit the container environment, so persist it for the job.
env | grep -E '^(PG|BACKUP_)' | sed 's/^/export /; s/=/="/; s/$/"/' > /tmp/backup.env
chmod 600 /tmp/backup.env
echo "$BACKUP_CRON . /tmp/backup.env && /bin/sh /usr/local/bin/sekke-backup.sh run > /proc/1/fd/1 2>/proc/1/fd/2" > /etc/crontabs/root
echo "[backup] Scheduled backups with cron '$BACKUP_CRON' (UTC), keeping $BACKUP_KEEP"
exec crond -f -l 8
