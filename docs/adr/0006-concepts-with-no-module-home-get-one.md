# Concepts with no module home get one; the router returns to wiring

ADR-0001 made the channel table thin wiring, but `settings.getRaw/setRaw` is a
schemaless escape hatch, so the settings table became a second database — and
every concept without a dedicated module accreted in `router.ts` handler bodies
or `main/index.ts` closures. Understanding one concept meant bouncing between
modules that each held a copy of the same blob logic:

- **The aiScan pending-draft queue** was parsed/serialized in four places: the
  `onDrafts` closures in *both* composition roots (parse → push → `slice(-20)`
  → stringify), `aiScan:getPending`, `aiScan:clear`, and `aiScan:removeDraft`
  (parse → splice → filter → stringify, plus a corrupt-blob reset). The copies
  could drift — and the queue's retention and healing semantics were untestable
  because no module owned them.
- **The wallnote** (`wallnote.v1`) had its parse/fallback/write/broadcast inline
  in two router handlers; no `wallnoteService` existed.
- **The doorbell's UniFi reverse-lookup** read the `unifi.imports.v1` map inline
  in the `doorbell:setCamera` handler, while `unifiService` owns that map — the
  lookup and the data it reads had different homes.

The decision: each concept gets one owning module. `aiScanService` gains
`pending()` / `enqueue()` / `clear()` / `removeDraft(batch, index)` and calls
`enqueue` itself inside `scanNow`, so the composition roots' `onDrafts` closures
shrink to the `push:aiDrafts` broadcast. A new `wallnoteService` owns the blob
and its fallbacks. `unifiService` gains `nativeIdFor(localCameraId)`, and the
doorbell handler becomes one line. `Services` gains `aiScan` and `wallnote`;
both composition roots wire them. All behavior is preserved exactly, including
the edge cases (corrupt blob replaced on enqueue, reset to `[]` on removeDraft,
out-of-range batch ignored).

## Considered Options

- **Leave the logic in the router, add tests through dispatch** (dropped). The
  interface is the test surface — testing through dispatch means booting the
  channel table and stubbing every service, for logic that is plain data
  transformation. The module home makes it a plain unit test.
- **A generic "blob store" module for all raw settings keys** (dropped). It
  would give every blob one home — but a home that knows nothing about any of
  them, which is the current problem with `settings` itself. Each concept's
  semantics (retention, healing, broadcast) differ; they belong with the
  concept.
- **Move the Frys/clipboard handlers (`groceries:openFrys`, `groceries:copyList`)
  into a module too** (dropped for now). They are thin wiring over already-tested
  pure functions (`@shared/groceries/frys`) plus OS adapters (shell, clipboard)
  that only the router imports; relocating them would move lines, not
  concentrate complexity. Revisit if they grow.

## Consequences

- `router.ts` loses ~60 lines of blob logic; handler bodies for aiScan,
  wallnote and doorbell are one-liners again.
- New tests: `tests/unit/aiScanQueue.test.ts` (retention, corrupt-blob healing
  both directions, empty-batch drop, out-of-range no-op), `tests/unit/wallnote.test.ts`,
  and `nativeIdFor` cases in `tests/unit/unifi.test.ts` — 640 passed.
- The remaining inline blob readers in the router (`doorbell` snapshot closure
  in the composition roots reads `unifi.host`/`unifi.apiKeyEnc`) are credential
  reads at the composition root, not domain logic; they stay.
