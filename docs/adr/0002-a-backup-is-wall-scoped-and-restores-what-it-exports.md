# A backup is wall-scoped and restores what it exports

The backup module (`src/main/services/backupService.ts`) exports a versioned
JSON snapshot — the portable tables and settings, never credentials, the
parental PIN, or pairing tokens — and uploads it to the configured WebDAV
folder. Three gaps made it unfit for the multi-wall flows the bring-up repo
documents: filenames carried no wall identity (auto backups were date-only,
manual uploads minute-precision, all in one shared `backups/` folder, so two
walls could overwrite or confuse each other), nothing ever pruned old files
(`listRemote` sliced the newest 30 for display while storage grew without
bound), and `restoreBackup` rebuilt the tables in one transaction but never
applied the exported `settings` — a restore silently dropped them. The
bring-up repo's ADR-0011 rejects the raw-SQLite SSH scripts and routes
multi-wall backup and restore through this module, which makes those gaps
load-bearing rather than theoretical.

The decision, four parts. **Wall-scoped names**: every backup file is
`openskylight-backup-<wall>-<YYYY-MM-DDTHH-MM-SS>.json`, auto and manual
alike, where `<wall>` is the machine's hostname, injected into
`createBackupService` as a dependency rather than read inside the module.
Filename sort is chronological order. **Symmetric restore**: `restoreBackup`
applies the exported settings, filtered to `PORTABLE_SETTING_KEYS`, inside
the same SQLite transaction as the table rebuild — the allowlist stays the
single decision point for what crosses a wall, and a rollback covers tables
and settings together. **Per-wall retention**: after each successful upload,
the module prunes to the newest 30 of its own wall's files through the
existing `listBackups`/`deleteFromFolder` interfaces, matching only its own
hostname prefix so one wall can never delete another wall's backups.
**Unchanged reach**: the cadence stays fixed at 24 hours, the format stays
`BACKUP_VERSION = 3`, and no new transport or CLI is added — headless
cross-wall restore is `backup:listRemote` + `backup:restoreFromRemote`,
which move a backup *name* while the bytes come from WebDAV.

## Considered Options

- **A user-configured wall name in settings** (dropped). More stable across
  hostname changes, but the multi-wall restore flow already names walls by
  hostname, and a new setting means types, defaults and UI for one string.
  The hostname arrives as an injected dependency, so tests stay hermetic and
  a settings-backed name can replace it later without touching the module's
  interior.
- **Keep restore tables-only** (dropped). The status quo exported settings
  that restore silently ignored — data loss on a same-wall restore, and a
  second, divergent definition of what a backup contains.
- **Restore only a family-level subset of settings** (dropped). It would
  split the allowlist into two lists that drift; if a key is wall-local, the
  fix is removing it from `PORTABLE_SETTING_KEYS`, not special-casing
  restore.
- **Configurable or hourly cadence** (dropped). The multi-wall document
  claimed hourly dumps; changing the default would mean more WebDAV writes
  for every existing user. The document is revised to state the real 24h
  cadence instead, and configurability remains a later, separate decision.
- **Mixed filename formats** (dropped). Date-only auto names beside
  minute-precision manual names do not sort chronologically, which makes
  "newest 30" retention ambiguous.
- **A new CLI or SSH transport for the JSON** (dropped, with bring-up
  ADR-0011). The existing WebDAV + RPC path already covers headless
  cross-wall restore; a CLI remains available if a wall ever lacks WebDAV.

## Consequences

- `createBackupService` gains injected dependencies — wall identity, a
  settings writer, and the store's list/delete operations beside the existing
  upload — and both call sites (`src/main/index.ts`, `src/server/index.ts`)
  wire them. The module's interior never reads the hostname, the settings
  service, or the WebDAV client directly.
- Settings restore is filtered to `PORTABLE_SETTING_KEYS`, so an older or
  hand-edited file cannot write unknown keys; `BACKUP_VERSION` is unchanged
  because the file format is identical — what changes is that restore now
  honors the settings the format always carried.
- Pruning matches the local wall's own filename prefix only. Cross-wall
  restore depends on wall B seeing wall A's files, so a wall's retention must
  never reach another wall's backups; the prefix match is the seam that
  guarantees it, and the tests pin it.
- Restoring an older backup now applies its settings where it previously
  applied none — a deliberate behavior change for existing users, recorded
  here because it is surprising without this context.
- GLOSSARY.md gains **Backup**. Tests cover wall-scoped naming, chronological
  name order, per-wall prune safety (including the never-delete-another-wall
  case), the settings round-trip inside the transaction, and the unchanged
  24h cadence.
