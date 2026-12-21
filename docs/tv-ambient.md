# TV screensavers (the ambient feed)

Non-interactive screens — a Roku TV, a Google TV — render the family day from
one read-only feed. This document is the contract for every client: the web
screensaver page in this repo, and the native clients (Roku BrightScript,
Android dream) that live in their own repos.

## The feed

```
GET /api/ambient?t=<token>          → 200 JSON (AmbientWireDto, see below)
GET /api/ambient-photo/<source>/<name>?t=<token>  → image bytes
```

- Served by the **companion server** (the same port phones use, default 8420),
  on the wall PC and on the CT 114 headless server.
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
| `weather` | `WeatherDto` (current + 5-day) or `null` |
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
cursor is hidden. Built to sit on a TV for hours: dark, always moving, large
type. The token fragment is stashed at boot exactly like a pairing QR.

This page is also the **design spec** for the native clients: same panels, same
rotation cadence, same feed.

## Minting a TV token

Tokens never expire; a TV token is an ordinary pairing token that gets baked
into the client at build/sideload time instead of typed in.

1. Mint at the **wall** (PIN-gated): the kiosk settings pairing QR calls
   `companion:issueToken`, which returns `http://<wall>:8420/#t=<token>`.
   Copy the token out of the fragment.
2. The token only needs to exist in the database the TV server reads. Because
   CT 114 pulls the wall's database (below), **a token minted on the wall
   arrives on CT 114 with the next sync** — mint once at the wall, use
   everywhere.
3. Revoking: `companion:unpairAll` at the wall revokes every token; the next
   sync carries the revocation to CT 114.

Client URLs after baking:

- Web screen (Google TV WebView dream, any browser): `http://<ct114>:8420/ambient#t=<token>`
- Native clients: `GET http://<ct114>:8420/api/ambient?t=<token>`, then fetch
  the `photos` URLs as-is.

## CT 114 headless server (the TVs' data source)

The wall PC keeps serving the wall display and the phones. The TVs read from a
headless server on CT 114 so screensavers keep working overnight. Why a pull
replica and not a second live app: integration secrets on the wall are
encrypted with its OS keychain and cannot be decrypted on CT 114 — but the
ambient feed needs no secrets. The database carries family data; the
screensaver photo caches are plain, already-downloaded files.

### Install (on CT 114)

```bash
# 1. Build and lay out ~/openskylight-tv
npm run build            # in the app repo
mkdir -p ~/openskylight-tv
cp -r out ~/openskylight-tv/out
mkdir -p ~/openskylight-tv/data ~/openskylight-tv/scripts
cp scripts/tv-pull-sync.sh ~/openskylight-tv/scripts/
cp scripts/tv-pull-sync.env.example ~/openskylight-tv/tv-pull-sync.env
# edit tv-pull-sync.env: WALL_HOST, WALL_DATA_DIR

# 2. SSH access to the wall (once): authorize this host's key on the wall
ssh-copy-id <wall-user>@<wall-ip>     # wall needs sqlite3 + rsync installed

# 3. systemd user units
mkdir -p ~/.config/systemd/user
cp scripts/tv-server.service scripts/tv-pull-sync.service scripts/tv-pull-sync.timer ~/.config/systemd/user/
systemctl --user daemon-reload
loginctl enable-linger "$USER"        # serve overnight, not just while logged in
systemctl --user enable --now tv-server.service
systemctl --user enable --now tv-pull-sync.timer
```

The first pull creates the data dir from the wall's copy; the companion server
port and `enabled` flag arrive with the wall's settings (the wall already has
the companion server on for phones). `tv-server.service` serves the web app on
`OSL_PORT` (8080) and the companion/ambient API on the synced companion port
(8420).

### What runs where

| piece | wall PC | CT 114 |
|---|---|---|
| family data entry (chores, events, settings) | yes | no (replica) |
| photo pulling (WebDAV/Immich), calendar sync | yes | no credentials, inert |
| ambient feed + screensaver page for TVs | yes (fallback) | yes (primary for TVs) |
| TV token minting | yes (PIN-gated) | arrives via sync |

The CT 114 server's own sync/updater/kiosk loops are inert without credentials;
it is a read-only replica that happens to serve the full web app behind its PIN.

## Native clients (phase 2/3, separate repos)

- **Google TV (TCL):** minimal Kotlin app — `DreamService` wrapping a WebView
  pointed at `/ambient#t=<token>`. Sideload the APK, then one-time ADB:
  `settings put secure screensaver_components <pkg>/.AmbientDreamService`,
  `settings put secure screensaver_enabled 1`, plus TCL's "Auto Launch"
  permission. Google locks Ambient Mode to its own sources by default; the ADB
  settings override that.
- **Roku (Hisense):** native BrightScript screensaver — manifest with
  `screensaver_title` (not `title`), entry point `RunScreenSaver()`, render the
  feed natively (no browser exists on Roku). Sideload the ZIP via the developer
  installer at `http://<roku-ip>/plugin_install`. Caveats: only one dev app can
  be sideloaded at a time, and Roku OS updates can remove non-certified
  channels.
