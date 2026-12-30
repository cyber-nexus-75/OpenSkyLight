# Request types derive from their schemas; vocabularies and prefixes declare once

ADR-0001 deferred deriving the contract's request types via `z.infer`:
"migrates incrementally as channels are touched, not as a big-bang rewrite."
This ADR is that migration's first increment — and it found the drift the
deferral was tolerating.

**The drift was live.** `CalendarViewKind` (the type) allowed `'recipes'` as a
`defaultView`; `settingsPatchSchema` (the validator) did not — a
renderer-typed-valid settings patch was rejected at runtime. `RecipeCreateInput`
and `RecipeUpdateInput` declared a `sourceUrl` field no schema validated, so
the transport silently stripped it (nothing sent it; the field is dead and the
derived types drop it). `ALLOWED_CHANNEL_PREFIXES` was a 37-entry hand-maintained
list with no compile-time tie to the contract — unlike `CHANNELS`, which is
tied via `Record<IpcChannel, ChannelMeta>`. `homeTileSchema` hand-listed its
config keys and grid bounds beside `TILE_SPECS`/`HOME_COLS`/`HOME_ROWS`,
coupled by comments only. And six push-payload `as` casts survived in the
renderer on events `MainPushEvents` already types — ADR-0001's claim that they
were gone was stale.

The decision, five parts. **Vocabularies declare once**: every string-union
the contract shares (`PERSON_ROLES`, `RECURRENCE_FREQS`, `EDIT_SCOPES`,
`CALENDAR_VIEW_KINDS`, `LIST_KINDS`, `MEAL_SLOTS`, `CHORE_ROUTINES`,
`CHORE_RECUR_FROM`, `REMINDER_ACK_STATUSES`, `EVENT_REMINDER_ACK_STATUSES`)
is a const array in `src/shared/types`; the type derives from the array and
the zod enum derives from the same array, so a value cannot exist in the type
but be rejected at runtime. **Request types derive from their schemas**:
`src/shared/ipc/schemas.ts` exports `z.infer` types beside the schemas that
validate them, and `src/shared/types` re-exports them at the old import path —
24 hand-written mirror interfaces are gone, consumers did not move, and
`IpcContract` needed no edit. **Prefixes derive from the channel table**:
`ALLOWED_CHANNEL_PREFIXES` moved to `channels.ts` and derives from the
`CHANNELS` key set, inheriting its compile-time tie. **The tile schema derives
from the catalogue**: `homeTileSchema` reads its config keys from `TILE_SPECS`
and its grid bounds from `HOME_COLS`/`HOME_ROWS`. **The push payloads use their
declared types**: the six residual casts are deleted; `window.osl.on` already
typed every callback against `MainPushEvents`.

## Considered Options

- **Big-bang: derive all 161 channels' req/res from schemas** (dropped, per
  ADR-0001). Response DTOs have no schemas at all — deriving them means
  writing 161 response schemas first, a different project. The increment
  migrates what has a validator today.
- **Derive `AppSettings` from `settingsPatchSchema`** (deferred). The patch
  schema is a strict, bounded subset; the settings shape is the full object
  `DEFAULT_SETTINGS` instantiates. Deriving one from the other inverts the
  dependency. What this ADR adds instead is a runtime exhaustiveness test:
  the patch schema's keys must equal `DEFAULT_SETTINGS`' keys, both
  directions, so the next drift fails in CI rather than on a wall.
- **Derive `HomeTile`/`HomeTileConfig` from `homeTileSchema`** (deferred).
  The schema's derived config shape is intentionally looser than the
  hand-written `HomeTileConfig` (per-type restriction lives in
  `sanitizeLayout`); deriving the renderer's tile types from it would loosen
  every tile consumer. The schema now derives from the catalogue, which was
  the drift direction that actually bit.
- **Keep the prefix list in `contract.ts`** (dropped). `contract.ts` cannot
  import `channels.ts` (channels imports contract), so the derivation lives
  where the table lives; the four consumers updated their import.

## Consequences

- `tests/unit/contractDerivation.test.ts` (16 cases) pins: prefixes cover
  exactly the channel table; the patch schema's keys equal `DEFAULT_SETTINGS`'
  keys both directions; `'recipes'` is accepted as a `defaultView` (pinned
  independently of the array, so dropping it from the array fails); every
  vocabulary array's values pass its schema and a bogus value fails;
  `homeTileSchema`'s config keys equal the `TILE_SPECS` union and its bounds
  equal `HOME_COLS`/`HOME_ROWS`. Mutation-tested: dropping `'recipes'`,
  dropping a settings key, and hand-drifting the tile keys each fail.
- `RecipeCreateInput`/`RecipeUpdateInput` no longer declare `sourceUrl`
  (dead field the transport already stripped); `RecipeDto.sourceUrl` — the
  response side, set by `importUrl` — is unchanged.
- `MEAL_SLOTS` is now a readonly tuple (`as const`) with `MealSlotKind`
  derived; consumers reading it (`.map`, `.indexOf`, `for…of`) are unaffected.
- Suite: 673 passed (657 + 16), both strict tsconfigs clean, zero consumer
  edits outside the four prefix imports and the six cast removals.
- Still hand-written, deliberately: response DTOs, `AppSettings`,
  `HomeTile*`/`HomeTileConfig`, and the inline request literals in
  `IpcContract` for channels whose schemas are anonymous (pantry, shopping,
  meals, lists items). Each is a future increment of this ADR's pattern.

## Addendum — the v0.18.0 preload regression and its fix (v0.18.1)

v0.18.0 shipped a production regression this ADR's change introduced: moving
the preload's `ALLOWED_CHANNEL_PREFIXES` import from `contract.ts` (type-only
graph) to `channels.ts` (runtime graph) pulled `zod` into the preload bundle,
and the preload build used `externalizeDepsPlugin()`, leaving
`require("zod")` external. The kiosk window runs `sandbox: true`
(src/main/window.ts), where a preload's require is polyfilled for 'electron'
and a few builtins only — the require threw, the preload died before
`contextBridge.exposeInMainWorld`, and every renderer invoke failed: empty
tiles and dead Settings on the wall while the main process looked healthy.
A wall that jumped 0.16.1 → 0.18.0 hit it on first restart; the database was
never at risk (verified read-only on the wall: all family data intact, and
the v0.18.0 backend served every channel correctly against a copy of the
wall's DB).

The fix, three parts: the preload config no longer externalizes deps (they
bundle into the CJS output, leaving only `require("electron")` external);
`scripts/check-preload-bundle.mjs` fails the build if the bundle externally
requires anything a sandboxed renderer cannot load (wired into
`npm run build`, so every release is gated; mutation-tested both directions);
and CI now runs `npm run build`, which it never did before — typecheck and
unit tests alone could not see this class of failure.
