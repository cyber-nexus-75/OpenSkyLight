#!/usr/bin/env bash
# Pull the family data + screensaver photo caches from the wall PC to this
# host's headless TV server, then restart the server on the fresh copy.
#
# Why a pull and not a live replica: integration secrets on the wall are
# encrypted with its OS keychain and cannot be decrypted here — but the ambient
# feed needs no secrets. The database carries the family data, and the
# screensaver photo caches are plain, already-downloaded files. The wall keeps
# pulling photos and syncing calendars; this host just serves the copies.
#
# Env (see tv-pull-sync.env.example):
#   WALL_HOST       ssh target of the wall PC, e.g. cybernexus@192.168.1.10
#   WALL_DATA_DIR   the wall's app data dir (Linux: ~/.config/OpenSkyLight)
#   TV_DATA_DIR     this host's data dir for the headless server
#   TV_SERVICE      systemd --user service to restart (default: tv-server.service)
#
# Runs from tv-pull-sync.timer; takes a flock so overlapping runs never happen.

set -euo pipefail

: "${WALL_HOST:?set WALL_HOST to the ssh target of the wall PC}"
: "${WALL_DATA_DIR:?set WALL_DATA_DIR to the app data dir on the wall PC}"
: "${TV_DATA_DIR:?set TV_DATA_DIR to the headless data dir on this host}"
TV_SERVICE="${TV_SERVICE:-tv-server.service}"

mkdir -p "$TV_DATA_DIR"
exec 9>"$TV_DATA_DIR/.tv-pull-sync.lock"
flock -n 9 || { echo "tv-pull-sync: another pull is running; skipping"; exit 0; }

STAGE="$(mktemp -d)"
cleanup() {
  rm -rf "$STAGE"
  ssh "$WALL_HOST" "rm -f /tmp/osl-tv-pull.db" 2>/dev/null || true
}
trap cleanup EXIT

# 1. Consistent database copy on the wall: sqlite's online backup API is safe
#    while the wall app is running (a plain copy of a live WAL database is not).
ssh "$WALL_HOST" "sqlite3 '$WALL_DATA_DIR/openskylight.db' \".backup '/tmp/osl-tv-pull.db'\""

# 2. Pull the database copy and the screensaver photo caches (plain files).
#    --ignore-missing-args: a wall that has never pulled photos has no cache dir.
rsync -az --ignore-missing-args "$WALL_HOST:/tmp/osl-tv-pull.db" "$STAGE/openskylight.db"
rsync -az --delete --ignore-missing-args "$WALL_HOST:$WALL_DATA_DIR/screensaver-cache/" "$STAGE/screensaver-cache/"
rsync -az --delete --ignore-missing-args "$WALL_HOST:$WALL_DATA_DIR/screensaver-cache-immich/" "$STAGE/screensaver-cache-immich/"

# 3. Swap in the fresh copy: brief stop, replace, start. Screensaver clients
#    simply retry their next fetch. The -wal/-shm sidecars must go with the old
#    database or they would replay into the new copy.
systemctl --user stop "$TV_SERVICE" 2>/dev/null || true
cp "$STAGE/openskylight.db" "$TV_DATA_DIR/openskylight.db"
rm -f "$TV_DATA_DIR/openskylight.db-wal" "$TV_DATA_DIR/openskylight.db-shm"
[ -d "$STAGE/screensaver-cache" ] && rsync -az --delete "$STAGE/screensaver-cache/" "$TV_DATA_DIR/screensaver-cache/"
[ -d "$STAGE/screensaver-cache-immich" ] && rsync -az --delete "$STAGE/screensaver-cache-immich/" "$TV_DATA_DIR/screensaver-cache-immich/"
systemctl --user start "$TV_SERVICE"

echo "tv-pull-sync: refreshed $(date -Is)"
