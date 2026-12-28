# A channel declares its metadata once; the lists derive

Channel metadata — the request schema, whether the channel sits behind the
parent PIN gate, the domain a mutation broadcasts, whether the companion may
call it — used to live in hand-maintained lists beside the handler
registrations: `PARENT_GATED`, `MUTATION_DOMAINS`, `COMPANION_REFUSED`, plus
the push-event type. Adding a channel meant editing up to six places, and the
lists had already drifted:

- `recipes:list` and `recipes:delete` were each registered twice; `Map.set`
  silently overwrote, so the effective handler depended on file order and
  `mealsService`'s recipe methods were dead code behind the contract.
- `MainPushEvents` was missing events the renderer already consumed
  (`push:wallnoteChanged`, `push:aiDrafts`, `push:doorbellRing`,
  `push:screensaverPhotos`) and the `'messages'` domain, and `broadcast` /
  the preload bridge were untyped, so nothing caught the drift.
- `MUTATION_DOMAINS` mapped `recipes:*` to `'meals'`, so a push invalidated
  `['meals']` but never `['recipes']` — a recipe edited from the phone left
  the wall's recipe list stale, while the local mutation path invalidated both.

The decision: `src/shared/ipc/channels.ts` declares each channel's metadata
once, keyed by `Record<IpcChannel, ChannelMeta>` so the key set agrees with the
contract at compile time. `router.ts` registers handlers against those
declarations and throws on a duplicate registration; `dispatch` reads the gate,
schema and domain from the declaration. The companion policy, the mutation
domain union and the push-event payloads derive from the same module, and a
test proves the declared keys and the registered handlers agree exactly.

## Considered Options

- **Keep the lists, add more tests** (dropped). Tests can catch drift after it
  happens; they cannot make six places agree by construction. The recipes
  double-registration compiled cleanly for weeks.
- **Derive the metadata from the type-level contract** (dropped). `IpcContract`
  is a type: its keys do not exist at runtime, and gate/domain/companion
  policy is runtime knowledge no type carries. The runtime declaration is the
  one that can be enumerated, tested and derived from.
- **Per-transport policy lists** (dropped). Three transports (Electron IPC,
  companion HTTP, server HTTP) would each keep a copy of the same policy and
  drift apart — the failure this decision removes.
- **Default-deny companion policy** (dropped, deliberately). The denylist is a
  documented product decision — pairing is minted behind the PIN, so a phone
  holding a token is already the credential — and flipping it would silently
  refuse channels the phone uses today. The declaration carries
  `companion: false` only for the exceptions, preserving current behavior
  exactly.

## Consequences

- Adding a channel means one declaration in `channels.ts` plus one handler
  registration; the gate set, domain map, companion policy and push typing
  follow. A channel added to the contract without a declaration is a compile
  error; a duplicate handler registration throws at build time; a test proves
  the declared and registered key sets agree.
- `recipes:*` consolidated onto `recipeLibrary` (extended with create/update
  from `mealsService`, whose recipe methods are deleted), and now broadcast
  the `'recipes'` domain — the renderer invalidates `['recipes']` and
  `['meals']`, parity with the local mutation path. `recipes:importUrl`
  previously broadcast nothing; it now broadcasts `'recipes'` too.
- `broadcast`, the preload bridge and `window.osl.on` are typed against
  `MainPushEvents`; the renderer's `as { domain?: string }` casts are gone.
  The one remaining cast sits at the SSE transport boundary in `webBridge.ts`,
  where the payload is genuinely untyped JSON.
- Request/response types still come from `IpcContract` hand-written beside the
  zod schemas; deriving them via `z.infer` migrates incrementally as channels
  are touched, not as a big-bang rewrite.
- GLOSSARY.md gains **Wall**, **Companion**, **Channel**, **Push event** and
  **Domain**.

## Update — the deferral is partially discharged (ADR-0009)

[ADR-0009](0009-request-types-derive-from-their-schemas.md) migrated the
request side: 24 hand-written mirror interfaces became `z.infer` re-exports
of the schemas that validate them, the shared string unions became
const arrays both the types and the zod enums derive from, and
`ALLOWED_CHANNEL_PREFIXES` now derives from the `CHANNELS` key set. The
push-payload casts this ADR claimed were gone were in fact six still
surviving; they are deleted there too. Response DTOs, `AppSettings` and the
inline request literals remain hand-written — each a future increment.
