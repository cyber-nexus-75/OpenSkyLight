# The backup allowlists derive from the schema; exclusions stay explicit

[ADR-0002](0002-a-backup-is-wall-scoped-and-restores-what-it-exports.md) made
the allowlists the single decision point for what crosses a wall — but the
lists themselves were hand-maintained beside the things they describe, the same
list-beside-the-thing class ADR-0001 eliminated for channels. Three drifts were
live or latent:

- **The wipe order omitted `messages` and `event_reminder_acks`.** Both are in
  `BACKUP_TABLES` but were absent from the hand-copied children-first list, so
  restoring a backup into a database that already held messages hit
  primary-key conflicts and rolled the *entire* restore back — the failure was
  silent until someone restored over real data.
- **The portable-settings list had no compile-time tie to `AppSettings`.** A
  new settings key defaulted to non-portable with no error anywhere; five keys
  (`palette`, `eventReminders`, `screensaver`, `nightDimming`, `groceries`)
  were already invisible to anyone reading the allowlist.
- **`stripNulls` was a no-op** extracted "for testability" — it fails the
  deletion test: deleting it moves nothing.

The decision, three parts. **`BACKUP_TABLES` derives** from the drizzle schema
(`getTableConfig` over every `sqliteTable` export) minus an explicit
`EXCLUDED_TABLES` list — `caldav_accounts` and `settings` (credentials and
machine-local trust), `sync_outbox` (per-device queue), `receipt_scans`
(machine-local: its `imagePath` points at this wall's disk, so the row without
the image would dangle on another wall; the pre-existing coverage test already
pinned this exclusion). A new family table is backed up by construction; a new
exclusion is a deliberate edit. **`WIPE_ORDER` derives** from the foreign-key
graph by Kahn's algorithm over the referenced-by edges — children first, a
cycle is a load-time error — so the wipe can never omit a backed-up table
again. **`SETTING_PORTABILITY`** is a `Record<keyof AppSettings, boolean>`:
every settings key is classified portable or machine-local, and a new key is a
compile error until classified. The portable semantics are exactly the
allowlist ADR-0002 decided — only the exhaustiveness is new, so
`BACKUP_VERSION` is unchanged. `stripNulls` is deleted.

## Considered Options

- **Keep the lists, add a coverage test** (dropped for the table set — such a
  test already existed and could not catch the wipe-order omission, because it
  compared the export list, not the wipe list; kept as a complement for the
  derived set). Tests catch drift after it happens; derivation removes the
  second copy.
- **Derive the exclusions too** (dropped). `getTableConfig` cannot tell which
  tables hold secrets or local paths — that is policy, and policy stays an
  explicit, reviewable list.
- **Flip more settings keys to portable** (dropped). Which preferences cross a
  wall is ADR-0002's decision; this ADR changes where the classification lives,
  not what it says. Flipping `palette` & friends is a separate decision.
- **Hand-maintain the wipe order with a permutation test** (dropped). A test
  would catch the omission after the fact; the derivation cannot omit.

## Consequences

- `tests/unit/backup.test.ts` gains a `derived allowlists` suite: every schema
  table is backed up or explicitly excluded (both directions), the wipe order
  is a permutation of the backed-up set and children-first over the FK graph,
  the portability Record covers every `AppSettings` key, a restore into a
  **non-empty** database succeeds (the regression test for the omitted tables),
  and a restore drives the settings appliers (ADR-0004).
- `BACKUP_TABLES` is now `string[]` in schema-definition order rather than a
  hand-ordered `as const` tuple; export order in the JSON file changes
  cosmetically, the format does not.
- The restore-into-non-empty-database bug is fixed by construction; existing
  users who hit it were told the backup was corrupt.
