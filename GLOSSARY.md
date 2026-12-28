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

**Ingredient line**:
One line of a recipe's ingredient list as written — "200 g spaghetti",
"1–2 tbsp olive oil", "# For the sauce". Parsed into quantity, unit, name and
note, with the raw line kept so the recipe always reads as it was written.
_Avoid_: Ingredient string, line item

**Servings**:
The yield a recipe's quantities are written for. Scaling multiplies every
quantity by target servings over this base; a range scales at both ends.
_Avoid_: Portions, yield

**Store**:
A shop the household buys groceries from, with **Aisles** in shopping order
and an optional search address for price links. A shopping line remembers its
store and aisle.
_Avoid_: Retailer, market

**Aisle**:
One section of a **Store**, ordered the way the household walks it; the
grocery list groups by aisle when shopping.
_Avoid_: Section, category

**Pantry**:
The food the household has at home, with quantities. Recipe ingredients
already stocked are left off the shopping list when a meal's ingredients are
added; cooking deducts what it uses.
_Avoid_: Inventory, stock
