# Multi-step domain verbs are one Channel each, not renderer sagas

The Channel contract was granular CRUD, so multi-step domain operations got
composed in UI code — where they are untestable, non-atomic, and re-implemented
per surface. Two lived in the tree:

- **Cook-mode pantry sync** (`RecipesView.tsx`): read `groceries:getState` →
  fuzzy-match the ingredient against pantry rows renderer-side → `pantry:adjust`
  → conditionally `shopping:add` in `onSuccess`. A crash between the deduct and
  the list add lost the add; the matching knowledge duplicated what
  `groceriesService` already owns main-side (the `nameKey` column exists
  precisely for this).
- **AI draft commit** (`SettingsSheet.tsx`): the draft→event conversion
  (date/time/allDay/repeat → `events:create` payload) was copy-pasted twice in
  one file — the manual review button and the scanned-from-Nextcloud button —
  and the scanned path chained `events:create` → `aiScan:removeDraft` itself.

The decision: one Channel per domain verb. `pantry:consumeIngredient`
(`{ name, recipeTitle? }` → `{ consumed, item, addedToShopping }`) does match +
deduct + low-stock add inside one main-side transaction in `groceriesService`,
on the `nameKey` column; the renderer's saga collapses to a single mutation plus
the toast. `ai:commitDraft` (`{ calendarId, draft, tz, source? }`) converts via
the new shared pure function `draftToEventInput` (`src/shared/ai/draftToEvent.ts`),
creates the event, and — when `source` names a pending-queue batch — removes the
draft from the queue in the same handler. Both channels declare their domain
(`groceries` / `events`), so the push broadcast refetches every surface.

## Considered Options

- **Keep the sagas, extract the steps into tested renderer helpers** (dropped).
  The steps would still be composed in UI code: non-atomic, and every surface
  re-composes them. The interface is the test surface — the verb belongs behind
  a Channel.
- **Put the draft conversion main-side only, unshared** (dropped). It is pure
  and both sides could need it; one shared function with tests kills the
  copy-paste class entirely.
- **A generic "workflow" channel runner** (dropped). Two verbs do not justify a
  framework; each verb is a plain handler over existing modules.

## Consequences

- `RecipesView.tsx` loses the pantry-matching saga and its `useGroceries` /
  `normalizeItemName` imports; `SettingsSheet.tsx` loses ~50 lines of duplicated
  conversion. New tests: `tests/unit/draftToEvent.test.ts` (timed, default-end,
  all-day shapes) and a `consumeIngredient` suite in `tests/unit/groceries.test.ts`
  (normalized match, no-match, zero floor, low-stock add with recipe note,
  bump-not-duplicate, above-minimum no-op) — 649 passed.
- Behavior notes: the consume now matches on the maintained `nameKey` column
  rather than re-normalizing DTO names renderer-side (equivalent, and correct
  even before the groceries query has loaded); the commit handler removes the
  queue draft only after the event create succeeds, as the chained version did.
- The Companion can call both channels (default-allow policy); no companion UI
  uses them yet.
