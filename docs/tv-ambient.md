# TV screensavers (the ambient feed)

Non-interactive screens — a Roku TV, a Google TV — render the family day from
one read-only feed. This document is the contract for every client: the web
screensaver page in this repo, and the native clients (Roku BrightScript,
Android dream) that live in their own repos. It records what we learned
deploying to a real wall PC (Surface, CachyOS) and a real TCL Google TV.

## The feed

```
GET /api/ambient?t=<token>          → 200 JSON (AmbientWireDto, see below)
GET /api/ambient-photo/<source>/<name>?t=<token>  → image bytes
```

- Served by the **companion server** (the same port phones use, default 8420),
  on the wall PC and on the TV host's headless server.
- Auth is the pairing token in the query string — the same pattern as the
  avatar route, because a Roku screensaver and an Android dream send no custom
  headers. Wrong/missing token → 401; repeated failures are rate-limited per IP
  like every other route.
- The feed is **read-only** and pre-joined: names, colors and times are
  resolved server-side so a native client renders without extra round trips.
- `photos` arrives as ready-to-use relative URLs (token included), so a client
  can hand them straight to an image view.

The DTOs live in `src/shared/types/index.ts` (`AmbientDto`, `AmbientWireDto`,
`AmbientDay`, `AmbientChoreItem`, …) — import them from `@shared/types`, do not
redefine them in a client. Shape summary:

| field | content |
|---|---|
| `generatedAt`, `zone`, `today` | when/where the feed was composed |
| `weather` | `WeatherDto` (current + daily) or `null` |
| `people` | id, name, color |
| `agenda` | today + tomorrow; items carry `color` and `people` names |
| `chores` | `{ total, done, items }` or `null`; items carry `personName` |
| `balances` | star balances joined to names/colors |
| `countdowns` | up to 5, with emoji and human label |
| `photos` | URLs into the screensaver photo caches (WebDAV + Immich pulls) |

The feed composes from the same services the app uses; a failing integration
(weather offline, empty photo cache) degrades to `null`/empty rather than
failing the whole feed.

## The web screensaver page

```
http://<host>:8420/ambient#t=<token>
```

`src/companion/src/pages/AmbientPage.tsx` — fullscreen, fixed dark palette,
alternates every 60 s between rotating fullscreen photos (20 s crossfade) and
the dashboard (clock, weather, agenda, chores progress, star balances,
countdowns). The clock ticks every second; the feed refreshes every 60 s; the
cursor is hidden.

**Layout: fixed design canvas, scaled to fit.** TVs report surprising CSS
viewports — our TCL reports **960×540 at dpr=2** for a 1920×1080 panel — so the
page lays out once on a 1280×720 design canvas and scales it to fit
(`useFitScale`), letterboxed if the aspect differs. Cards clip
(`overflow-hidden`) with per-card item limits and "+N more", because a TV
cannot scroll. Design at 1280×720 rather than 1920×1080 so type renders ~1.5×
larger relative to the layout — a 10-foot UI needs big text.

The token fragment is stashed at boot exactly like a pairing QR. This page is
also the **design spec** for the native clients: same panels, same cadence,
same feed.

## TV tokens

Pairing tokens never expire, so a TV token is an ordinary token whose
plaintext gets baked into the client at build/sideload time. Because the wall's
kiosk data dir is read-only for the admin account (below), the token is
**minted on the TV host** and re-merged into the database after every pull:

1. Generate once on the TV host: `python3 -c "import secrets; print(secrets.token_urlsafe(32))"`.
2. Put it in `tv-pull-sync.env` as `TV_TOKEN=` (mode 600).
3. `tv-pull-sync.sh` re-merges its sha256 into `companion.tokens.v1` after
   every pull (merging, never replacing — tokens paired on the wall, e.g.
   phones, keep working on the replica too; same 20-token cap as the app).

Client URLs after baking:

- Web screen (Google TV WebView dream, any browser): `http://<tv-host>:8420/ambient#t=<token>`
- Native clients: `GET http://<tv-host>:8420/api/ambient?t=<token>`, then fetch
  the `photos` URLs as-is.

Revoke: remove the hash from the store (or `companion:unpairAll` at the wall
revokes everything, wall and replica alike after the next pull).

## The wall PC (what we learned)

- The kiosk app runs as its own user **`kiosk`** (user unit
  `openskylight-kiosk.service`, AppImage at `/opt/openskylight/`), so the real
  data dir is **`/home/kiosk/.config/openskylight/`** — not the admin
  account's `~/.config/openskylight` (that one is an empty database).
- The admin account cannot read `/home/kiosk` by default. One-time grant, run
  on the wall as the admin user (needs their sudo password):
  `grant-tv-access.sh` — traverse-only on `/home/kiosk` and `.config`,
  read+traverse on the data dir recursively, plus a default ACL so new files
  (WAL, new photos) stay readable. The script verifies the grant and documents
  the revoke commands in its header.
- The wall's login shell is **fish**: remote commands must be fish-safe (simple
  quoted forms are fine) or wrapped in `bash -s`.
- SSH from the TV host uses a `~/.ssh/config` Host alias with the right
  `IdentityFile` (e.g. `Host wall` → `IdentityFile ~/.ssh/id_ed25519_surface`),
  so scripts can just `ssh wall`.
- `sqlite3` and `rsync` must exist on the wall. The wall's companion server is
  enabled on :8420 (the admin helper health-checks it), so the synced settings
  carry `companion.enabled=true, port=8420` to the replica automatically.
- `openskylight-admin` (NOPASSWD for the admin account) can `status`,
  `restart`, `logs`, `install PATH`, `install-latest` — useful for updating
  the wall without a password prompt.

## The TV host (headless server)

The wall PC keeps serving the wall display and the phones. The TVs read from a
headless server on an always-on host (CT 114) so screensavers keep working
overnight. Why a pull replica and not a second live app: integration secrets
on the wall are encrypted with its OS keychain and cannot be decrypted on the
TV host — but the ambient feed needs no secrets. The database carries family
data; the screensaver photo caches are plain, already-downloaded files.

### Install (on the TV host)

```bash
# 1. Build and lay out ~/openskylight-tv
npm run build            # in the app repo, from a recent main
mkdir -p ~/openskylight-tv/data ~/openskylight-tv/scripts
cp -r out ~/openskylight-tv/out
cp scripts/tv-pull-sync.sh scripts/start-server.sh ~/openskylight-tv/scripts/
cp scripts/start-server.sh ~/openskylight-tv/
# runtime deps for the bundle (it require()s these externally):
cd ~/openskylight-tv && npm init -y && npm install --omit=dev \
  better-sqlite3 drizzle-orm fast-xml-parser ffmpeg-static ical.js luxon rrule ws zod

# 2. Config: cp scripts/tv-pull-sync.env.example ~/openskylight-tv/tv-pull-sync.env
#    fill in WALL_HOST (ssh alias), WALL_DATA_DIR (/home/kiosk/.config/openskylight),
#    TV_DATA_DIR, TV_TOKEN; chmod 600. Pick a free OSL_PORT (8080 may be taken
#    by another app on the host — ours is 8081; the companion port comes from
#    the synced wall settings, 8420).

# 3. Always-on WITHOUT root: this host denies `loginctl enable-linger`, so the
#    deploy uses cron (the host's existing always-on mechanism):
#      * * * * *   pgrep -f "node out/server/index[.]js" >/dev/null 2>&1 || \
#                    OSL_PORT=8081 ~/openskylight-tv/start-server.sh >> ~/openskylight-tv/server.log 2>&1
#      */15 * * * * . ~/openskylight-tv/tv-pull-sync.env; \
#                    ~/openskylight-tv/scripts/tv-pull-sync.sh >> ~/openskylight-tv/pull.log 2>&1
#    The bracket in the pgrep pattern stops it matching its own command line.
#    Hosts WITH linger can instead use the systemd units (below) and set
#    TV_SERVICE=tv-server.service in the env file.
```

`scripts/` also carries `tv-server.service`, `tv-pull-sync.service`,
`tv-pull-sync.timer` for hosts where `loginctl enable-linger` works: copy them
to `~/.config/systemd/user/`, `systemctl --user daemon-reload`, enable the
service and timer, and set `TV_SERVICE=tv-server.service` so the pull script
restarts through systemd instead of managing the process directly.

### What runs where

| piece | wall PC | TV host |
|---|---|---|
| family data entry (chores, events, settings) | yes | no (replica) |
| photo pulling (WebDAV/Immich), calendar sync | yes | no credentials, inert |
| ambient feed + screensaver page for TVs | yes (fallback) | yes (primary for TVs) |
| TV token minting | — | yes (re-merged after every pull) |

The TV host's own sync/updater/kiosk loops are inert without credentials; it is
a read-only replica that happens to serve the full web app behind its PIN.

### Ops gotchas (hit during the real deploy)

- `pkill -f "node out/server/index.js"` self-matches the invoking shell's
  command line and SIGTERMs it — use the bracket form `index[.]js`.
- Swapping the database with plain `cp` truncates the live file beneath a
  running server — the pull stops the server first and uses
  `cp --remove-destination`.
- Processes started from an interactive agent shell may be reaped when the
  call ends; cron's children persist. That is why the always-on mechanism here
  is cron, not a shell-started `nohup`.
- `--sdk_root=~/...` does not tilde-expand after `=` (Android SDK installs).

## Native clients

- **Google TV (TCL)** — `~/tv-dream` (not yet in a repo): dependency-free
  Kotlin app. `AmbientDreamService` (the dream) and `PreviewActivity`
  (launcher, `am start` for on-demand testing) share `AmbientWeb.kt`, a WebView
  loading the baked `AMBIENT_URL`. Build:
  `gradle assembleDebug -PAMBIENT_URL='http://<tv-host>:8420/ambient#t=<token>'`.
  Do NOT set `useWideViewPort`/`loadWithOverviewMode` — they can force a ~980px
  layout viewport that scales up and crams the grid. Sideload with
  `adb install -r`. Dream activation on Google TV is the open problem: the
  secure settings (`screensaver_enabled`, `screensaver_components`,
  `screensaver_default_component`, `screensaver_activate_on_sleep`) are
  accepted but Google TV's Ambient Mode ignored them — check the TV's own
  Settings → Screensaver list and community workarounds. TCL also wants its
  "Auto Launch" permission granted for the app.
- **Roku (Hisense):** native BrightScript screensaver — manifest with
  `screensaver_title` (not `title`), entry point `RunScreenSaver()`, render the
  feed natively (no browser exists on Roku). Sideload the ZIP via the developer
  installer at `http://<roku-ip>/plugin_install`. Caveats: only one dev app can
  be sideloaded at a time, and Roku OS updates can remove non-certified
  channels.
