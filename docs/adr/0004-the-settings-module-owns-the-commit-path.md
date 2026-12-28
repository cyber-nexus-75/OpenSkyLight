# The settings module owns the commit path; every writer applies through it

The `settings:set` IPC handler did three things: write the rows, poke the OS
autostart (`kiosk.setLaunchOnStartup`), and restart/retune the Companion server
(`companion.applySettings`). The invariant "every settings change is *applied*"
lived in how that one handler called the shallow settings module — so any writer
that bypassed the handler silently skipped the apply step. ADR-0002's symmetric
restore was exactly that writer: it writes portable settings through `setRaw`
inside its own transaction, so restoring a backup that changed `companion.port`
or `launchOnStartup` left the database, the running server, and the autostart
file disagreeing until reboot. `kiosk.pickFolder` also calls `settings.set`
directly, outside the router entirely.

The decision: the settings module gains a commit path. `set(patch)` writes, then
notifies registered appliers; `apply(patch)` notifies without writing, for
writers that commit inside their own transaction and apply after it commits;
`onApply(fn)` registers an applier once at the composition root, after the
services it touches exist (`settings.apply` reads the list at call time, so
registration order relative to `createBackupService` does not matter). Both
composition roots (`src/main/index.ts`, `src/server/index.ts`) register one
applier — autostart on `launchOnStartup`, Companion restart on `companion` — and
`createBackupService` gains an injected `applySettings` dep that
`restoreBackup` calls with the portable patch after its transaction commits.
The router's `settings:set` handler is a one-liner again.

## Considered Options

- **Keep the apply step in the IPC handler, make restore call it too** (dropped).
  It puts the invariant back in a caller: the next writer that bypasses the
  handler reintroduces the bug, and the handler stays the one place that knows
  which services react to which keys.
- **Appliers injected at `createSettingsService` time** (dropped). Kiosk and
  Companion do not exist yet when settings is created in either composition
  root; registration after construction solves the ordering without forward
  references.
- **Apply inside the restore transaction** (dropped). Side effects (server
  restart, autostart file write) do not roll back with the SQLite transaction;
  applying after the commit keeps the transaction's atomicity meaningful.

## Consequences

- A restore that changes `companion` now restarts the Companion server on the
  restored port, and one that changes `launchOnStartup` rewrites autostart —
  the behavior ADR-0002 promised but could not deliver from inside its
  transaction. This is a deliberate behavior change for existing users,
  recorded here because it is surprising without this context.
- `SettingsService` gains `apply` and `onApply`; the ten Map-backed test stubs
  gain no-op implementations. New tests: `tests/unit/settingsService.test.ts`
  (set notifies, apply notifies without writing) and a backup test proving a
  restore drives the appliers with the restored patch.
- Raw internal keys (`auth.pinHash`, `cameras.v1`, `unifi.*`, …) still bypass
  the commit path via `getRaw`/`setRaw` — deliberately: they are credentials and
  machine-local state, not AppSettings, and no applier reacts to them.
