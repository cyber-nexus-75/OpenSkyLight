# OpenSkyLight

An open-source, fully standalone family calendar display — a [Skylight Calendar](https://myskylight.com) alternative with no subscription, no cloud account, and no Home Assistant. One Electron app owns the whole touchscreen: calendar, family member color coding, Google sync, weather, chores, rewards, lists, meals, news, live cameras, and a photo screensaver.

## What it looks like

The customizable home screen — a big clock and a 3-day weather glance in the
header, with drag-and-drop tiles for today's events, the week ahead, meals,
chores progress, and star balances:

![Home screen](docs/screenshots/home.png)

At sunset it switches itself to a warm dark palette (here with a live news tile
swapped in):

![Home screen in dark mode](docs/screenshots/home-dark.png)

| Week view with the meal strip | Touch-first event editor |
| --- | --- |
| ![Week view](docs/screenshots/week.png) | ![Event editor](docs/screenshots/editor.png) |

| Month view | Chore board with star rewards | Family lists |
| --- | --- | --- |
| ![Month view](docs/screenshots/month.png) | ![Chores](docs/screenshots/chores.png) | ![Lists](docs/screenshots/lists.png) |

The companion app (pair by QR or six digits, served by the display itself — no cloud):

| Lists on your phone | Chores on your phone |
| --- | --- |
| ![Companion lists](docs/screenshots/companion-lists.png) | ![Companion chores](docs/screenshots/companion-chores.png) |

Every screenshot is generated from a clean install by `node scripts/shot-readme.mjs`,
which seeds demo data through the app's real IPC layer — so they stay honest.

## Status

**All planned milestones (M0 – M6) complete**, plus auto-update and a customizable home screen:

- **Customizable Home screen** (the default view): a 12×6 tile dashboard you
  arrange yourself — drag, resize, add, and remove tiles in a PIN-gated edit
  mode with snap-to-grid ghosts. Eleven tile types: today's events, this-week
  agenda, weather, chores progress, star balances, any list, today's meals,
  clock, cycling photos, news headlines, live cameras, BirdNET-Go bird
  detections, birthdays, a shared note, a whiteboard, and reminders (clock and
  weather tiles are off by default — the header already shows both). Tapping a
  tile jumps to its tab.
- **Event reminders**: the family default lead time (at the start, or up to two
  hours before) with a per-event override — including "off" — and a per-event
  **countdown**, so "🎄 in 9 days — Christmas at Grandma's" sits under the header
  in every view and along the bottom of the screensaver. Countdowns are calendar
  days in your zone, guessed themselves an emoji from the title, and leave when
  the thing is over.
- **Habit streaks**: a lightning bolt on the chore board and on each routine
  group, counting the days in a row a person finished a whole routine. A day with
  nothing due steps over rather than breaking, and unfinished today is not a
  break yet; milestones (3, 7, 14, 21, 30, 60, 100…) get one cheer.
- **Chores on their own clock**: besides a schedule, a chore can come back a set
  number of days *after it is done* — skip a week and it waits instead of turning
  into a week of chores owed.
- **Whiteboard** (home tile): finger or stylus drawing with six colours, three pen
  sizes, a real eraser, undo, redo and clear. The doodle survives a reload.
- **Messages**: send a note to the whole house from the phone's Message tab (or
  from Settings) and it takes over the display until someone taps OK — optionally
  scheduled, optionally read out loud. Unlike a reminder, it belongs to whoever is
  standing there rather than to one person.
- **Photo and video screensaver**: photos *and* clips in one rotation, captions
  from a text file beside each photo (or typed in Settings), and subfolders as
  albums you can switch off one by one.
- **Display options**: text size (small / medium / large, which scales every
  view) and one-tap **US holidays** as a normal local calendar, computed rather
  than downloaded.
- **Themes** (Settings → Theme): the warm paper planner it ships with, a
  quieter sage, and five holiday palettes — Blossom for Valentine's, Fireworks
  for the long Fourth of July weekend, Spooky for October, Harvest for
  Thanksgiving, and Festive from December 1st into January 2nd. Set it to
  **Automatic** and the house changes with the season on its own; pick one and
  it stays. Every palette carries both a light and a dark variant, so sunset to
  sunrise keeps working whichever one you choose.
- **Bird detections (BirdNET-Go)**: point a tile at your
  [BirdNET-Go](https://github.com/tphakala/birdnet-go) instance on the LAN and
  see the latest birds it heard — species, confidence, and a photo — refreshing
  every ~20 seconds. Photos are proxied through the kiosk so the sandbox stays
  intact; paste the dashboard URL and the app trims it to the right address.
- **IP camera tiles (RTSP)**: add any camera's rtsp:// URL and watch it live on
  the home screen (~1s latency). The bundled ffmpeg remuxes the camera's H.264
  stream without transcoding (near-zero CPU) to a token-guarded localhost
  WebSocket; camera URLs (which contain credentials) are DPAPI-encrypted and
  never leave the main process. Cameras must provide an H.264 stream (set the
  camera substream to H.264 if tiles show "unavailable").
- **UniFi Protect cameras in one tap**: point the app at your UniFi OS console
  (an API key from Control Plane → Integrations) and every camera it knows
  about shows up in Add Tile → Camera; importing one resolves that camera's
  RTSPS stream on the console and stores it encrypted, exactly like a
  hand-added camera. Works from Settings → General too, so a revoked key shows
  its error with a retry instead of an empty list.
- **Reminders** (new tab + home tile): a timed nudge — once, daily, or on
  chosen weekdays — for one person or the whole family. When it comes due the
  display wakes from the screensaver, chimes, and shows a full-screen card with
  Done / Snooze; it never auto-dismisses, and an unanswered reminder is still
  waiting when the house comes back.
- **Rewards page** (new tab): pick a person and spend their stars in the store,
  see what is waiting to be handed over, and read the history of everything
  already given. A parent's Manage mode is the same catalogue including paused
  rewards, so pausing is reversible rather than a one-way door.
- **Family assistant** (new tab, BYO endpoint): ask about your own data —
  "what is on this week?", "who has the most stars?" — and it answers from the
  calendar, chores, meals, lists, rewards and reminders. It can also propose
  changes ("add swimming every Tuesday at 4pm"); every proposal is a card you
  confirm, and nothing is written until the parent PIN is entered, after which
  the change goes through the same IPC pipeline a person tapping a form uses.

- Week / Day / Month / Agenda (List) views, touch-first with ≥48px targets
- Family member profiles with per-person colors and filter chips
- Local calendars with full event create/edit/delete from the screen
- Recurring events (daily/weekly/monthly/yearly, weekday picker, end date) with
  Google-style **this / this-and-following / all** edit and delete scopes
- **Two-way Google Calendar sync**: loopback OAuth with PKCE (your own free
  Google Cloud credentials), incremental pull with sync tokens (60s polling),
  push of local edits with If-Match etags and last-writer-wins conflict
  resolution, person assignments round-tripped via extended properties
- **ICS feed subscriptions** (read-only, conditional GET, 30-minute refresh)
- **Weather header** via Open-Meteo (no API key): current conditions plus the
  next two days right in the header (on wide displays), tap for the full 5-day
  forecast; city search and °F/°C in settings
- **Parental PIN lock** (scrypt-hashed, enforced in the main process): settings,
  calendar/people management, and sync configuration sit behind a 4–8 digit PIN
- **Chores & routines**: per-child daily/weekly/one-time chores grouped into
  morning/evening routines on a per-person chore board with big tap-to-check
  circles; parents manage definitions behind the PIN
- **Star rewards**: completed chores earn stars (append-only ledger, balance is
  always the sum); kids redeem rewards in the Rewards tab, and the page shows
  what is waiting to be handed over plus the full redemption history
- **Custom lists** (groceries, to-dos, anything): color-coded cards with
  tap-to-check items, clear-done, shared by the whole family
- **Groceries & pantry** (new "Groceries" tab + companion tab): a weekly order
  list with a store handoff (per-item deep links into the Fry's/Kroger search,
  copyable text/CSV — the app never drives a logged-in store session; store URL
  configurable in Settings → General), a pantry inventory with quantities and
  low-stock tracking ("add low stock" pushes everything low onto the order),
  receipt scanning (camera or photo on the kiosk, photo upload from a paired
  phone) with **on-device OCR** (tesseract.js, language data cached locally) —
  parsed items are reviewed and confirmed before they update the pantry — and
  **voice commands** on both the display and the phone ("add 2 gallons of milk",
  "we're out of eggs", "what's low", "send the list to Fry's", "scan the receipt")
- **Companion app** for phones and computers: pair with a QR code or six digits,
  then edit anything the display can from any browser on your Wi-Fi — served by
  the display itself, no cloud (see "Companion app" below)
- **Meal planning**: breakfast/lunch/dinner/snack per day, edited from a tap on
  the meal strip in the Week and Day views
- **Photo screensaver**: point it at a folder of family photos; after the
  configured idle time it crossfades through them with a clock overlay (photos
  are served through a sandbox-safe custom protocol, never direct file access)
- **Sleep schedule**: the screen goes dark on a nightly window (overnight
  ranges supported), the display power-save blocker is released so the OS can
  power the panel down, and a tap wakes it for five minutes
- Launch-on-startup toggle, single-instance lock, crash auto-relaunch
- Built-in on-screen keyboard (no reliance on the Windows touch keyboard), with
  **Copy** and **Paste** keys: a webhook URL, a CalDAV password or an API key
  pasted on the wall goes in one tap instead of being typed out on glass
- Warm "paper planner" visual design (Fraunces + Nunito, linen + ember palette)
- **Dark mode that follows the sun**: by default the display switches to a warm
  dark palette at sunset and back at sunrise — sun times computed locally from
  your weather location (no network), falling back to 7pm–7am without one.
  Settings → General → Appearance also offers always-Light / always-Dark.

### Companion app (phones and computers)

Anything on your home Wi-Fi — a phone, a laptop, a desktop — can edit the family
without walking to the display. It is the same web app and the same data:

1. On the display: Settings → General → **Companion app** → enable
2. Pair the device, whichever is easier for what is in your hand:
   - **Pair a phone** — scan the QR code with the phone's camera
   - **Pair a computer** — the display shows six digits for five minutes; open
     the address shown on the computer and type them in
3. On a phone, use the browser's **Add to Home Screen** — it installs like an
   app with its own icon. A computer just keeps the address in a tab.

How it works and what to know:

- The display itself serves the app on your network (default port 8420) — no
  cloud, no accounts; everything stays in your house. Each pairing is one
  device; **Unpair all devices** in settings revokes every one at once.
- Pairing is minted at the wall behind the parental PIN and is good for one
  device: a QR scan immediately, a code once it is typed. A paired device holds
  parent-level access to everything the PIN unlocks — the exception is the
  handful of things that need someone standing at the display (the native file
  pickers, the update install) or belong to the wall itself (its clipboard).
- It is plain HTTP on your LAN, so it is meant for your side of the router. To
  reach it from away from home, put the kiosk machine on a VPN such as Tailscale
  and use its VPN address — do not forward the port.
- If a device can't connect, allow OpenSkyLight through **Windows Firewall**
  (Private networks) on the kiosk machine.
- Away-from-home access: run [Tailscale](https://tailscale.com) on the kiosk
  and your phone and it works from anywhere, unchanged. (Traffic on your LAN is
  plain HTTP — fine for a home network, which is the threat model here.)

### Server mode (host on a server, open from any device)

Instead of installing the Electron app on the display, you can run the whole
app **headless on a server** (a home server, NAS, Raspberry Pi, VM) and open
the full kiosk UI in a browser on any device — the Surface tablet, a wall
mounted tablet, a phone. The server owns the SQLite database, all sync
(Google/CalDAV/ICS/WebDAV), cameras, and the companion pairing; browsers just
render the UI over HTTP.

```bash
git clone <this repo> && cd OpenSkyLight
npm ci --ignore-scripts && npm rebuild better-sqlite3   # native module for plain Node, not Electron
npm run build
npm run start:server          # = node out/server/index.js
```

Then on the display device, open `http://<server-ip>:8080/` (add it to the
home screen / run the browser in kiosk mode — see
[openerskylight](https://github.com/cyber-nexus-75/openerskylight)
for a Surface setup script that does exactly this).

Configuration (environment variables):

| Var | Default | Meaning |
| --- | --- | --- |
| `OSL_DATA_DIR` | `./data` | where `openskylight.db` and caches live — protect this directory |
| `OSL_PORT` / `OSL_HOST` | `8080` / `0.0.0.0` | listen address |
| `OSL_SERVER_TOKEN` | unset | when set, every page/API call needs a session: open `http://<server>:<port>/api/login?t=<token>` once per device (sets a cookie) |
| `OSL_PUBLIC_URL` | `http://<lan-ip>:<port>` | externally reachable base URL, used as the Google OAuth redirect |

How it works and what to know:

- One port serves everything: the web app (static SPA), the RPC API
  (`POST /api/rpc/<channel>`), live push updates (SSE `GET /api/events`),
  photos/avatars (`/media/osl-*/...`), camera streams (`/camera-ws` WebSocket),
  and the Google OAuth redirect (`/__oauth/google`). The same channel table and
  **parental PIN gate** as the desktop app are enforced server-side — PIN-gated
  operations return `LOCKED` until `auth:verifyPin` succeeds.
- Google sign-in in server mode doesn't need a browser on the server: tap
  connect on any device, the consent URL is pushed to that browser, and Google
  redirects back to the server itself.
- The screensaver/sleep schedule still work: the browser reports its own idle
  time to the server, and while awake it holds a screen wake lock.
- Auto-update is off in server mode (the stub makes it a no-op) — update by
  rebuilding/restarting the process. Secret storage falls back to the `plain:`
  format (no OS keychain on a server), so keep `OSL_DATA_DIR` private
  (filesystem permissions).
- Traffic on your LAN is plain HTTP — fine for a home network. Put it behind
  Tailscale or a reverse proxy with TLS for anything wider, and set
  `OSL_SERVER_TOKEN` if the LAN isn't fully trusted.

### TV screensavers (the ambient feed)

Non-interactive screens — a Roku TV, a Google TV — render the family day from
one read-only feed: `GET /api/ambient?t=<token>` on the companion port, plus a
fullscreen screensaver page at `/ambient#t=<token>` (rotating photos alternating
with the dashboard: clock, weather, agenda, chores, stars, countdowns). A
headless server on an always-on host (CT 114) serves the TVs overnight, pulling
the wall's database and photo caches over SSH on a timer. Token minting, client
URLs, the CT 114 install, and the native-client notes (Roku BrightScript,
Android dream) are in [docs/tv-ambient.md](docs/tv-ambient.md).

### Connecting Google Calendar

1. Create a free Google Cloud project, enable the **Google Calendar API**
2. Configure an OAuth consent screen (External, add yourself as a test user)
3. Create an OAuth client of type **Desktop app**
4. In the app: Settings → Calendars → paste the client ID + secret → Save & connect
5. Sign in via the browser window that opens, then choose which calendars to sync

### Ideas for later

Recipe storage, drag-to-reorder lists, portrait-layout pass, hard panel
power-off via the Win32 API, AI imports (Magic Import-style), companion
mobile/web access.

## Releases and auto-update

Installed apps check GitHub Releases every 6 hours (and shortly after boot).
Updates download in the background, show a "Restart now" pill on the display,
and install themselves silently at 03:30 if nobody taps it.

Each step is written to the journal as `[updater] …` (check result, download,
the 03:30 it is waiting for, install), so a wall that did not update can be
asked why:

```bash
journalctl --user -u openskylight-kiosk.service | grep '\[updater\]'
```

To ship a release:

```bash
npm version patch        # or minor/major — bumps package.json and creates the tag
git push --follow-tags
```

The `Release` GitHub Action builds the installer on a Windows runner, runs the
test suite, and publishes the release; every kiosk picks it up automatically.

## Kiosk setup (Windows)

1. `npm run dist`, then run the installer from `dist/` on the kiosk machine
2. In the app: Settings → General → enable **Launch on startup**
3. Windows Settings: set power options so the OS never sleeps (the app manages
   display dimming through its own sleep schedule), enable auto-login
4. The installed app runs fullscreen kiosk by default; launch with
   `OpenSkyLight.exe --windowed` if you ever need a window

## Development

```bash
npm install        # also rebuilds better-sqlite3 for Electron
npm run dev        # windowed dev mode with hot reload
npm run dev -- --kiosk   # fullscreen kiosk in dev
npm run dev:companion    # companion web app with hot reload (proxies /api to a running kiosk)
npm run build:server     # headless server bundle -> out/server
npm run start:server     # run the web-app server (see "Server mode" above)
npm test           # unit tests (run inside Electron's Node for the native module)
npm run typecheck
node scripts/e2e-smoke.mjs   # launches the built app and creates an event end-to-end
npm run dist       # NSIS installer + portable exe (Windows)
```

Production builds run fullscreen kiosk by default; pass `--windowed` to opt out.
Data lives in SQLite at `%APPDATA%/openskylight/openskylight.db`.

## Architecture

- **Electron + React 19 + TypeScript**, bundled with electron-vite
- **SQLite (better-sqlite3 + Drizzle)** in the main process is the single source of truth
- Renderer is fully sandboxed; all access goes through a **typed IPC contract**
  (`src/shared/ipc/contract.ts`) with zod validation at the main-process boundary
- Recurrence is stored as RRULE masters + exception rows and expanded at query
  time in `src/shared/recurrence/expand.ts` (rrule + Luxon, DST-safe, heavily unit-tested)
- State: TanStack Query over IPC + Zustand for view state
- The same main-process channel table also runs **headless** (`src/server/`) as a
  Node web server: browsers get the renderer over HTTP with `window.osl`
  bridged to `POST /api/rpc/:channel` + SSE push (`src/renderer/src/webBridge.ts`);
  the `electron` module is aliased to a stub at bundle time