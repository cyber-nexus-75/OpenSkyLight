# OpenSkyLight

The vocabulary of the family calendar wall: what the display is, what the phone
is, and what travels between them.

## Language

**Wall**:
The display the app runs on — the renderer surface in the kiosk session, the
thing a family glances at. The main process owns the machine; the wall renders
what it is given.
_Avoid_: Display, screen, kiosk UI (the kiosk session is the display manager's
word for the session, not the app)

**Backup**:
The versioned, secret-free JSON snapshot of the family dataset a **Wall**
exports — the portable tables and settings, never credentials, the PIN, or
pairing tokens. Named for the wall that produced it so several walls can
share one remote folder; a restore applies exactly what the export wrote.
What is portable is declared once: the table set derives from the schema minus
an explicit exclusion list, the wipe order from the foreign-key graph, and
every **AppSettings** key is classified portable or machine-local in one
exhaustive Record (`SETTING_PORTABILITY`).
_Avoid_: Dump, raw database copy, archive

**Companion**:
The paired phone's web app, served by the main process over the LAN. A thin
client over the same **Channels** the wall uses; pairing is minted at the wall
behind the PIN, so a phone holding a token is already the credential.
_Avoid_: Phone app, remote, mobile client

**Channel**:
One operation in the IPC contract between a surface (wall or companion) and the
main process — `chores:complete`, `settings:set`. Each channel declares its
metadata once (its request schema, whether it needs the parent credential, the
domain a mutation broadcasts, whether the companion may call it); the gate
list, the domain map and the companion policy derive from those declarations.
_Avoid_: Endpoint, route, RPC method, message

**Push event**:
A notification from the main process to a surface that something changed —
`push:dataChanged` with its domain, `push:doorbellRing`, `push:syncStatus`.
Typed by `MainPushEvents`; a surface subscribes through the bridge and refetches
the domain it names.
_Avoid_: Notification, broadcast (the bus verb), websocket message

**Domain**:
The refetch vocabulary a **Push event** carries: `events`, `people`,
`calendars`, `settings`, `lists`, `meals`, `recipes`, `chores`, `groceries`,
`reminders`, `messages`, `cameras`. One union, shared by main (which broadcasts
it) and the surfaces (which invalidate their queries against it). What each
domain refetches — its query-key roots — is declared once in
`src/shared/ipc/domainKeys.ts` (`DOMAIN_KEYS`) and consumed by the Wall's push
subscription, both surfaces' mutation hooks, and the restore broadcast; those
lists used to be hand-copied per call site and drifted.
_Avoid_: Category, topic, slice
