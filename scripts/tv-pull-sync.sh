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
# Wall notes: the kiosk app runs as the `kiosk` user, so WALL_DATA_DIR is
# /home/kiosk/.config/openskylight and the wall account needs the read grant
# (grant-tv-access.sh). The wall's login shell is fish — the remote commands
# below are kept to simple quoted forms that fish parses identically. SSH
# authenticates via the Host entry in ~/.ssh/config (IdentityFile).
#
# Env (see tv-pull-sync.env.example):
#   WALL_HOST       ssh target of the wall PC (alias or user@ip)
#   WALL_DATA_DIR   the kiosk user's app data dir on the wall
#   TV_DATA_DIR     this host's data dir for the headless server
#   TV_HOME         install dir holding out/ (default: parent of TV_DATA_DIR)
#   TV_SERVICE      optional systemd --user service to restart; when UNSET the
#                   server is managed as a plain process (start-server.sh),
#                   which is what cron-driven hosts without linger use
#   TV_TOKEN        optional: plaintext TV pairing token; its hash is re-merged
#                   into companion.tokens.v1 after every pull, because the pull
#                   overwrites the database and the wall copy cannot carry a
#                   token minted only here
#
# Runs from cron or tv-pull-sync.timer; takes a flock so overlaps never happen.

set -euo pipefail

: "${WALL_HOST:?set WALL_HOST to the ssh target of the wall PC}"
: "${WALL_DATA_DIR:?set WALL_DATA_DIR to the app data dir on the wall PC}"
: "${TV_DATA_DIR:?set TV_DATA_DIR to the headless data dir on this host}"
TV_HOME="${TV_HOME:-$(dirname "$TV_DATA_DIR")}"
TV_SERVICE="${TV_SERVICE:-}"

mkdir -p "$TV_DATA_DIR"
exec 9>"$TV_DATA_DIR/.tv-pull-sync.lock"
flock -n 9 || { echo "tv-pull-sync: another pull is running; skipping"; exit 0; }

stop_server() {
  if [ -n "$TV_SERVICE" ]; then
    systemctl --user stop "$TV_SERVICE" 2>/dev/null || true
  else
    pkill -f "node out/server/index[.]js" 2>/dev/null || true
    sleep 1
  fi
}

start_server() {
  if [ -n "$TV_SERVICE" ]; then
    systemctl --user start "$TV_SERVICE"
  else
    "$TV_HOME/start-server.sh" >> "$TV_HOME/server.log" 2>&1
  fi
}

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
stop_server
cp --remove-destination "$STAGE/openskylight.db" "$TV_DATA_DIR/openskylight.db"
rm -f "$TV_DATA_DIR/openskylight.db-wal" "$TV_DATA_DIR/openskylight.db-shm"
[ -d "$STAGE/screensaver-cache" ] && rsync -az --delete "$STAGE/screensaver-cache/" "$TV_DATA_DIR/screensaver-cache/"
[ -d "$STAGE/screensaver-cache-immich" ] && rsync -az --delete "$STAGE/screensaver-cache-immich/" "$TV_DATA_DIR/screensaver-cache-immich/"

# 4. Re-merge the TV token (the pull replaced the database; the wall copy
#    cannot carry a token minted only here). Merges, never replaces: tokens
#    paired on the wall (phones) keep working on this replica too.
if [ -n "${TV_TOKEN:-}" ]; then
  TV_TOKEN="$TV_TOKEN" TV_DB="$TV_DATA_DIR/openskylight.db" python3 - <<'PY'
import hashlib, json, os, sqlite3
token = os.environ["TV_TOKEN"]
db = os.environ["TV_DB"]
h = hashlib.sha256(token.encode()).hexdigest()
con = sqlite3.connect(db)
row = con.execute("SELECT value FROM settings WHERE key='companion.tokens.v1'").fetchone()
hashes = json.loads(row[0]) if row and row[0] else []
if h not in hashes:
    hashes = (hashes + [h])[-20:]  # same cap as the app's token store
    con.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('companion.tokens.v1', ?)",
        (json.dumps(hashes),),
    )
    con.commit()
con.close()
print(f"tv-pull-sync: TV token present ({len(hashes)} tokens in store)")
PY
fi

start_server

echo "tv-pull-sync: refreshed $(date -Is)"
