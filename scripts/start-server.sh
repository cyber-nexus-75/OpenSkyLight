#!/usr/bin/env bash
# start-server.sh — start (or restart) the CT 114 headless TV server as a plain
# process. Used by cron (@reboot) and by tv-pull-sync.sh on hosts without
# systemd linger; hosts with linger can use tv-server.service instead.
#
# Env: TV_HOME (default: this script's parent dir), TV_DATA_DIR (default:
# $TV_HOME/data), OSL_PORT (default 8080).

set -euo pipefail

TV_HOME="${TV_HOME:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
TV_DATA_DIR="${TV_DATA_DIR:-$TV_HOME/data}"
OSL_PORT="${OSL_PORT:-8080}"

pkill -f "node out/server/index[.]js" 2>/dev/null || true
sleep 1

cd "$TV_HOME"
OSL_DATA_DIR="$TV_DATA_DIR" OSL_PORT="$OSL_PORT" OSL_HOST=0.0.0.0 \
  nohup node out/server/index.js >> "$TV_HOME/server.log" 2>&1 &

# wait for health so callers know the swap is complete
for _ in $(seq 1 30); do
  if curl -fsS -m 2 "http://127.0.0.1:$OSL_PORT/api/health" >/dev/null 2>&1; then
    echo "start-server: up on port $OSL_PORT"
    exit 0
  fi
  sleep 1
done
echo "start-server: server did not become healthy; see $TV_HOME/server.log" >&2
exit 1
