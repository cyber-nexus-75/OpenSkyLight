# A domain declares what it refetches once; the surfaces derive

[ADR-0001](0001-a-channel-declares-its-metadata-once.md) made main declare each
channel's mutation **Domain** once, in `src/shared/ipc/channels.ts`. The other
half of that decision — what a Domain *means* for refetch, the query-key roots a
surface invalidates when the domain changes — stayed hand-copied at every call
site, and drifted in both directions:

- The Wall's push subscription (`usePushInvalidation`) kept an if-chain that
  disagreed with the Wall's own mutation hooks: a `settings` push invalidated
  only `['settings']` while the local mutation also invalidated `occurrences`
  and `weather` — so a settings change made **from the Companion** left the
  Wall's weather and occurrences stale. `people` pushes missed `occurrences`;
  `events:ackReminder` pushes missed `eventReminderDue`.
- `rewards:*` declare the `chores` domain, but the push chain knew nothing of
  the rewards keys — a reward redeemed from the phone left the Wall's rewards
  list, redemptions and history stale.
- `camera:add`/`camera:remove`/`unifi:importCamera`/`doorbell:setCamera`
  declared **no domain**, so a camera added from the phone invalidated nothing
  on the Wall.
- `meals:addIngredients` declared `lists`, so a phone adding ingredients left
  the Wall's meals stale.
- The Companion forked the hook list with its own copies, invalidating
  `['history']` — a key no query anywhere uses — and missing `meals` on recipe
  changes and `messagesDue` on message changes.
- A restore rewrote the whole portable dataset but broadcast 5 of the 11
  domains (router.ts, twice, hand-copied) while the Wall's BackupSection hand-
  invalidated 6 keys — most of the restored dataset stayed stale everywhere.

The decision, three parts. **`DOMAIN_KEYS`** (`src/shared/ipc/domainKeys.ts`)
declares each domain's query-key roots once, as `Record<MutationDomain,
string[][]>` so a domain without an entry is a compile error; each list is the
union of what every surface needed (over-invalidation refetches, under-
invalidation is the bug), and keys are root prefixes since react-query matches
partial keys. **Mutations invalidate by domain**: a `useChannelMutation(channel,
extraKeys?)` helper on each surface derives its list from the channel's
declared domain, so a local mutation can never drift from what a push for the
same change invalidates; channels that declare no domain (status and config
mutations) keep their status keys as explicit extras. **Restore announces
everything**: `MUTATION_DOMAINS` is now a runtime array in `channels.ts` (the
type derives from it), and both restore handlers broadcast every domain through
one `broadcastAllDomains()` instead of two hand-copied 5-domain blocks;
BackupSection refetches `allDomainKeys()`.

## Considered Options

- **Keep the if-chain and the hand lists, add more tests** (dropped). Tests
  catch drift after it happens; they cannot make five copies agree by
  construction — the same reasoning ADR-0001 used against the main-side lists.
- **Per-surface maps** (dropped). The Wall and the Companion would keep two
  copies of the same knowledge and drift apart — the Companion's fork is the
  evidence. One shared map, two transport adapters (`ipcInvoke` vs `rpc`).
- **Give every mutating channel a domain** (dropped). Status and config
  mutations (`caldav:connect`, `auth:*`, `webdav:*`, …) have no data domain to
  announce; their status keys stay explicit extras at the mutation site. Domains
  were added only where a real cross-surface staleness bug existed: `cameras`
  (new domain) on camera add/remove/import and doorbell camera selection,
  `events` on `ai:importEvents`, and `meals` (was `lists`) on
  `meals:addIngredients`.
- **Derive the restore broadcast from the backup module's table list**
  (deferred). Broadcasting all domains is correct today — a restore rewrites
  everything portable — and simpler than a table→domain mapping that does not
  exist yet; deriving it is a candidate for the backup-allowlist work.

## Consequences

- Adding a domain means one entry in `MUTATION_DOMAINS` plus one in
  `DOMAIN_KEYS`; a channel declaring a domain no map entry knows is a compile
  error, and `tests/unit/domainKeys.test.ts` proves the runtime halves agree
  and pins the specific drift fixes (settings → weather, chores → rewards,
  events → eventReminderDue, people → occurrences, meals → lists, cameras).
- Behavior changes, all in the direction of freshness: pushes now invalidate
  strictly more keys than before (union semantics), the Companion's
  `useSettingsPatch` invalidates the settings domain's keys instead of every
  query (its 20s `LIVE` polling covers anything the map misses), and restores
  announce all 12 domains instead of 5.
- Component-level hand invalidations that remain (AssistantView's applied
  actions, DisplaySection's holiday add, the camera sections' local refetches)
  are same-surface immediate invalidations; the map governs cross-surface push
  and the mutation hooks. Consolidating them is optional follow-up, not a drift
  risk.
- GLOSSARY.md's **Domain** entry gains `cameras` and the `DOMAIN_KEYS`
  declaration.
