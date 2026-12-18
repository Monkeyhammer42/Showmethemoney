#!/bin/sh
# Weekly data refresh. Run from cron (see docs/HOSTING_VPS.md).
set -eu
cd "$(dirname "$0")"
docker compose run --rm app pnpm --filter @workspace/scripts import:full
