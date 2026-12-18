#!/bin/sh
# Daily database backup, keeps the last 14. Run from cron (see docs/HOSTING_VPS.md).
set -eu
cd "$(dirname "$0")"
mkdir -p backups
docker compose exec -T db pg_dump -U tracker -d tracker --no-owner | gzip > "backups/tracker-$(date +%F).sql.gz"
ls -1t backups/tracker-*.sql.gz | tail -n +15 | xargs -r rm --
echo "Backup done: backups/tracker-$(date +%F).sql.gz"
