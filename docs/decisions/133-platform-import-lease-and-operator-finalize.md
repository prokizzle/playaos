# ADR-133: Per-org import lease and operator finalize of imported camp years

**Status**: Accepted
**Date**: 2026-11-12

## Context

The platform importer (`apps/platform`, ADR-132's importer rules) opens every source camp year as
planning and never completes, publishes or archives one (playa-0i3qp.11.5.13 PR 1). The portal and
the API refuse to finalize such a year, or archive its event, while its import intent record stands.
Something has to verify an imported year and lift that refusal. It must not complete a year that is
missing rows.

Two imports, or an import and a finalize, can run for the same org at once. One run can provision
or map a year while another is attributing that year's rows, or verify a year while rows are still
going in. An import spans many transactions on pooled connections (one per table write), and can be
killed mid-run by the platform's function timeout (300 s for the execute route) or a deploy.

## Decision

1. **One running import or finalize per org, held as a row lease.** `public.migration_runs` keeps one
   row per run. The partial unique index `migration_runs_one_running_per_org` allows one `running` row
   per org. That row is the lease. A session advisory lock was rejected because it does not survive a
   pooled connection, and the lease must outlive any one transaction.
   - **Acquire:** first an unlocked read: a running row with a fresh heartbeat is a 409 at once. A
     running import holds the org lock through each table write, so waiting on the lock could take
     minutes. Otherwise one transaction takes the org FOR NO KEY UPDATE (`lockOrgYearOwnership`) with
     `lock_timeout` 5 s, expires a running row whose heartbeat is older than 15 minutes, then inserts
     the new row. A unique violation or a lock timeout is a 409. The locked recheck is what makes the
     stale takeover safe; the unlocked read only answers busy sooner.
   - **Heartbeat:** every 60 seconds on a timer, each beat its own transaction. A beat that updates
     no row aborts the run's `AbortSignal`.
   - **Fence:** every write transaction of a run takes the same org lock and checks that its row is
     still `running` before it writes. A run that was expired while it stalled writes nothing when it
     wakes. GoTrue user creation is outside the database and cannot be fenced: a stale run may create
     an auth user after losing the lease. The next run gets "already registered" and re-resolves that
     user by email, so it converges without a duplicate.
   - **Release:** in `finally`, conditional on `status = 'running'`, with counts and error codes only
     in `summary`.
   - **15 minutes is a chosen bound, not a measured one.** The timer heartbeat keeps a long table
     from looking dead, so the bound only has to cover a stalled heartbeat. A killed run blocks the org
     for at most this long, unless an operator clears it sooner (point 5).
2. **The run row is the audit record.** Every finalize that acquires the lease ends with a row whose
   `summary.outcome` names what happened, refusals included: `verified`, `already_verified`,
   `not_imported`, `source_unrecorded`, `source_project_mismatch`, `requirements_unrecorded`,
   `source_missing`,
   `source_status_changed`, or `pending` with the count and its org-wide part. A `verified` or
   `pending` summary also stores the rows left out as final (`excluded`, `excludedTables` as
   `table:reason:count:parentTable`, `excludedSample` as source ids), which the run history
   renders with the finalize panel's sentence. `holder` is
   the acting platform user. No separate audit table.
3. **The operator finalizes one year at a time under Org > Import.** Under the lease, the finalize
   re-reads the year's intent and the current source. It refuses unless the connected source is the
   project the year was imported from: another project's rows would not count as pending. It refuses
   when the source year is gone or its status changed. It also refuses while any source row the
   import writes is not in the id map. Pending for year Y is every unmapped row whose candidate years
   include Y, plus every unmapped row with no candidate year; the year verifies only when both are
   zero. One rule gives a row's candidate years, and the pending check has no year logic of its own:
   it asks the runner's row builders what they would write, without writing (`builtMainYear` over the
   runner's column transform, same-name auto-copy and payer-request year; `builtFanoutYear` over
   `buildFanoutRow`).
   - A row's candidate years are the years the runner would write for it under every mapping that
     applies, default and recorded. A split, a value map or a constant onto `year` yields the year it
     writes, never the source's.
   - Where the runner writes no year for the row (its target has no `year` column, or the mapping
     drops it, such as pack bins), the row takes its `table_id` parents' candidate years, from every
     mapping of the parent: a shift signup takes its shift's.
   - A fan-out row's candidate years are the year `buildFanoutRow` writes (`year_joined`, else
     `created_at`) plus its parent row's, so it is pending in both (fail closed).
   - A year-less table the operator attributes in map-fields (pending payer requests, the base-dues
     Givebutter selection) takes the camp years the import recorded for it.
   A row with no candidate year (an account-global table such as profiles or payments, an email log
   with no broadcast, a container, an attributed table with no recorded year) blocks every year: a
   year's rows reference account-global rows, so the year is not complete while one is missing. A
   generic parity test runs every mapping kind the plan grammar accepts through the runner and checks
   that each written row's year is one of its candidate years, and that nothing is pending afterwards;
   a new kind without a fixture fails the typecheck. The panel shows the two counts apart ("this
   year" and "org-wide"), with the tables behind each.
   The rows a row transform deliberately does not import are never pending
   (`PENDING_EXCLUSIONS`): provider selections other than base dues, profiles without a usable
   calendar feed token, and duplicate refund ids. Each is reported as a run warning instead.
   A group C child whose parent is imported and whose parent's event is archived now is final
   (`year_closed`) and not pending either. The year may still be open, because an event that no camp
   year targets can be archived at any time. Pending recomputes this from the current target state
   on every call, with the runner's own rule (`inheritedEvents` and `archivedRows` in
   `migration-participation.ts`), and never from a stored flag. A signature's events are its
   document's, its application's and its participation's; any one archived makes the signature final.
   Pending reads each reference from the row the runner's own builder builds (`builtMainRow`, with the
   lookups `loadRowLookups` reads), so a copied, constant or twice-remapped reference resolves as a
   re-run resolves it. A row the runner drops before its event check (an unresolved `skip_row` or
   `fail` FK, such as a member not yet imported) stays pending. A group C child's recorded requirement
   keeps its whole mapping for this (`reduceMapping`), with its id strategy (auto-copy skips its
   column) and the member id map the recording run resolved members through (`memberMapKey`).
   Finalize runs with the default plan, whose member source can differ from the run's, so it reads
   the member map from the record, never from its own plan. A recorded requirement is evaluated
   with what it recorded only: a record with no member map (its plan mapped no profiles) resolves
   no member, as that run did. The finalize plan's member source completes only the finalize
   plan's own mappings. Completeness is explicit: `reduceMapping` writes `format`
   (`REQUIREMENT_FORMAT`) on a group C record only when it holds the whole mapping, and a group C
   record without that exact value is `partial`, whatever fields it has. A partial record cannot
   rebuild the run's row, so it never makes a row final. #2492's records (`idStrategy: auto` and
   only table-id parents, written for every table) are partial. Pending counts a row while any
   requirement of its key does, so a group C child such a record counts stays pending under an
   archived parent until a re-run records its mapping whole. Bump the format when
   the builder reads something a record does not hold.
   Known limit: a re-run does not clear such a row yet. The complete record it writes proves the
   row final, but the partial record still counts it, and no record is ever removed. Finalize names
   these rows apart (`legacy_record`, `legacyHeld`): "N <table> row(s) are held by an import record
   from an earlier version of the importer; re-running the import does not clear them yet." The exact
   path out is playa-0i3qp.11.139: a re-run whose table finished (done, or incomplete for row-level
   reasons only) writes a fenced supersession record naming the partial record it replaces, matched
   on target table, source table, id-map key and fan-outs, and pending then drops the partial
   record's count only for rows the complete record also places. The org's bound source project
   (`ORG_SOURCE_KEY`) is the origin identity for that match, since a recorded requirement carries none. The runner's prepare and the writer under lock use the same rule,
   and for a group C row an archived event decides before a missing parent, member or signer,
   and before the hold of an earlier table's unfinished rows (`archivedChildren` before `holdRows`).
   Every other child stays pending (fail closed): its parent is not imported or not in the org, the
   parent has no event, or the event is live. Such rows are listed as `excluded` beside the pending
   tables. Finalize's message and the panel state the consequence for each table: "N <table> row(s)
   were not imported because the event of their <parent> is archived; they will not be imported."
   The tables checked are the default plan's enabled tables plus every requirement any import
   recorded (decision 4), so a custom mapping or fan-out a later run disables still has to be
   complete. A table the source schema does not expose is skipped; a failed schema read refuses.
   Import and finalize read the source through one reader (`migration-source-read.ts`), and it
   never takes a short or shifted read as the whole table. A keyed table is read by keyset paging:
   ordered by its primary key (from the OpenAPI document), each page asks for the keys after the
   last one read (a row-value comparison for a composite key, `migration-source-keyset.ts`) until a
   page comes back empty. A row that exists for the whole read cannot be skipped by an insert or a
   delete elsewhere, and the source's `max-rows` only makes pages smaller. An exact count is taken
   before the first page and after the last; the rows read must equal both, or the read fails with
   `source_read_unstable`, as it does when a key comes back twice. A missing count fails with
   `source_read_truncated`. Finalize and its listing add a keys-only second pass and require the
   same key set.
   PostgREST gives no snapshot across requests, so this bounds a concurrent change rather than
   excluding it: a source written between the passes and the certificate can still differ.
   Verification assumes the source is write-frozen, and the panel tells the operator to freeze
   source writes before finalizing; an enforced freeze is out of scope. A table with no primary
   key is read in one request, which is one consistent query, and only when that page holds its
   whole count; otherwise, or when a key cannot be carried in the page filter, the read fails with
   `source_no_primary_key`, naming the table.
   Two of those mappings can resolve the same source row under one id-map key (the default and a
   recorded variant). The row is one pending identity, keyed by id-map key, target and source id:
   it counts in the year when any mapping places it there, otherwise once org-wide when any places
   it in no year, and not at all only when every mapping places it in another year. A mapping that
   resolves no year for the row therefore blocks every year, whatever another mapping says: an
   outcome can add a block, never remove one. Before playa-0i3qp.11.141 an "another year" outcome
   beat "no year", so a row the default plan places in no year and a recorded variant in year X
   counted in no year other than X, and such a year could finalize while the row was unimported.
   Otherwise it completes the year to its source status (`completeImportedCampYear`), from planning,
   or from active when an admin activated the year and the source year is finalized. An
   activated year whose source is still planning is verified without a status change, since a
   locally advanced year is never moved back. Each active case needs the year's intent record. An active year
   whose event has no dates yet is verified against that event, and keeps its date blocker. In the
   same transaction it records
   `camp_years:import_verified` `<year>` in `migration_id_map`. That marker lifts the portal and API
   refusal (`unverifiedImportedYearBlocker`). The intent record stays as history.
4. **The import records its provenance in `migration_id_map`** (`migration-provenance.ts`), right
   after it opens the years (or fails to) and in one fenced transaction, each record pointing at the
   year's event. Recording is a prerequisite: if it fails, the run aborts before any table write and
   its lease is released as `failed` with `summary.error = "provenance_unrecorded"`. Otherwise a run
   for a year that already has its requirements marker could import a new mapping's rows that
   finalize never checks.

   An org imports from one source project. The id maps are org-wide, so the org's origin is recorded
   once, as `migration:org_source` `<project origin>` → the org id, under the fence and before any
   import write. That holds whatever years the run opens, including a run that opens none. A later run
   from another project fails as a prerequisite before any write, with
   `summary.error = "source_project_mismatch"`, and the id maps stay unchanged. An org that already
   has id-map rows but no `migration:org_source` (imported before this record existed) is refused
   with `summary.error = "origin_unrecorded"` until its origin is recorded. Recording provenance
   checks the origin again inside its transaction.

   The run also refuses, before any write, a plan with an enabled table with two mappings onto
   `year` (`summary.error = "requirement_unresolvable"`). A stored requirement the runner would refuse
   that way counts its rows org-wide (`unresolvable_year`) and never throws.

   Source reads are evidence only from a key that bypasses RLS: an anon or publishable key reads
   what RLS lets it, and an import or finalize would take that for the whole source. Connect probes
   the key against GoTrue's admin API (list one user), which only a service-role or secret key
   passes, and seals no session for a key that fails. The execute route and every finalize request
   (listing and finalize) probe again. Anything but a 200, a transport error included, refuses with
   `source_key_not_service_role`. The session stores nothing new; neither the key nor the probe's
   response body is logged.
   - `camp_years:import_source` `<year>:<project origin>`, one per imported year. An import from
     another project is refused (above), so a year's record is never replaced.
     A year imported before this record existed, or by a run that died before recording, has none,
     and finalize refuses it until an import from the source records it.
   - `migration:year_attribution` `<id-map key>:<year>`, for each attributed year-less table. A
     table attributed to several years across runs counts its unmapped rows in each of them.
   - `migration:requirement`: each table the run's plan enabled, with its fan-outs, reduced to what
     the pending check reads (year columns, `table_id` parents, fan-out targets; for a group C child
     its whole mapping, id strategy and `memberMapKey`) and stored as stable JSON → the org id (`migration-requirements.ts`). Never removed, so a later run that disables the
     table leaves it. A requirement that does not parse refuses finalize rather than being skipped.
   - `migration:requirements_recorded` `<year>`, once a run recorded its requirements while the
     year existed. A year without it was imported before requirements were recorded, and finalize
     refuses it (`requirements_unrecorded`) until an import records them.
   No schema change: these follow the intent record's shape.
5. **Only the finalize completes a year.** `migration-finalize.ts` is the only allowed caller of
   `completeImportedCampYear` in the platform app, and no import-run file may import it
   (`importer-never-completes.test.ts`).
6. **The operator can clear a stuck run, never a live one.** Org > Import lists the org's last 20
   runs, newest first, with each run's outcome from its summary. A running row whose heartbeat is
   older than 3 minutes (three missed 60-second beats) is shown as stuck, with "Clear stuck import".
   The clear runs under the org lock and is conditional on the row still being running and stale, so
   a run that beat meanwhile is left alone and a clear can never take the lease from a healthy run. It
   sets the row 'expired' and adds `cleared_by` (the platform user) and `cleared_at` to its summary.
   The cleared run's fence then refuses its writes, its next beat aborts it, and the next acquire
   succeeds at once. Rows are never deleted: they are the run history.
7. **The operator records an unrecorded origin once, and never rebinds it.** An org imported before
   the import recorded its source project is refused every later import (`origin_unrecorded`).
   "Record source project" under Org > Import binds the org to the project its migration session
   connects, after the session's key is re-verified as service-role. It runs under the org's lease
   (an `import`-kind run with `year` null), so it cannot race an import's `claimImportOrigin`. It
   refuses an org that already has an origin, whichever project is connected (`origin_recorded`), an
   org with no imported rows (`nothing_imported`: its first import records the origin), and a
   project another imported year did not come from (`source_project_mismatch`). Its run row is the
   audit record: holder, time, and `summary.action = "record_origin"` with the origin and outcome.
   No schema change.
8. **Finalize names what blocks a year.** `completeImportedCampYear` throws
   `ImportedYearCompletionError`, a `SettingsError` that carries a named refusal and the blocking
   prerequisite: `year_missing`, `year_not_completable` (the year's status), `another_year_active`
   (the active year) or `year_event_unmapped` (the mapping's blocking reason). The finalize returns it
   as `lifecycle_refused`, stores the refusal name in the run summary, and the panel tells the
   operator which prerequisite to fix. Any other lifecycle conflict returns as `lifecycle_conflict`
   with its message, and a run cleared mid-finalize returns `lease_lost`; none reaches the operator
   as a generic retry.

9. **A reference to an imported parent comes through that parent's import** (#2512, Copilot
   overview on ce7fc1c53). A column whose foreign key names another importer target
   (`ownedReferenceColumns`, read from the Drizzle schema) holds the parent's target id, and the
   writer checks only that the id exists in the org. A wrong id that exists passes. A scholarship set
   to an unrelated discount code links `(org, event, code)` in `discount_code_events`, which makes that
   code eligible for the event's payments. So the plan may write such a column only with a `table_id`
   remap through a key that writes the parent (`keysWriting`: a mapping of this plan or the default
   plan that targets it, or a fan-out onto it), or the member map for `profiles`. A copy, rename,
   split, constant, generated value, value map or fan-out column onto it is refused, and a same-name
   source column never auto-copies into it. The runner refuses such a plan with
   `RunPrerequisiteError("reference_unowned")` before anything is written (`assertOwnedReferences`),
   and the wizard's validator reports the same issues from the same function. As defence in depth,
   the scholarship writer also withholds a row whose code no id map of the org names as a target
   (`parent_missing`, "imported discount code"), so it is never linked. A row transform may fill such
   a column by auto-copy only when `TRANSFORM_OWNED_WRITES` declares it, resolved through the parent's
   id map; the one entry is base dues onto `givebutter_tier_mappings.fee_tier_id`. Finalize fails
   closed on a mapping or recorded requirement that copies or sets such a column
   (`unownedColumnWrites` in `underArchivedParent`): it never proves a row final, so the row stays
   pending, even under a complete record written before this rule.

   Every rule keyed on a column name compares the DB name the writer inserts (`canonicalColumnFor`,
   the writer's own `canonicalTargetRow` naming), not the plan's spelling (Copilot r4562590121). The
   writer keeps a property-form alias (`feeTierId`) over the DB name, so an alias would both pass a
   rule keyed on `fee_tier_id` and override a value the importer sets under the DB name: a remap's
   target id, the event, a profile's `supabase_user_id`, a fan-out's parent. So a plan may not name a
   target column by its alias at all: the runner refuses it with
   `RunPrerequisiteError("column_aliased")` before anything is written (`assertCanonicalColumns`),
   and the validator already rejects any name that is not a DB column. The default plan uses DB
   names only.

   Finalize reads a recorded requirement without the plan its remap keys name, so a remap through a
   key that imports some other table, or any key with entries, could resolve a row to a real parent
   (Copilot r4562590050). The run therefore records, on each remap onto such a column, the parent it
   proved the key imports (`owns`, from `remapOwner`, the runner's own `keysWriting` rule), and the
   requirement format is 2. Finalize treats a row as final only when every such remap carries that
   evidence for the column's parent (`unprovenRemaps`); a format 1 record carries none, so it is
   partial and its rows stay pending (`legacy_record`).

   "A key that writes the parent" proves nothing if one key can also hold rows of another table: a
   plan could import bike types under the discount codes' key (`scholarships:discount_codes`), with
   an id strategy that keeps a source column naming a manual code, and a scholarship remapped through
   that key would name that code and link it to the event's payments (#2512, A1). So one id-map key
   names rows of one target table only (`migration-key-ownership.ts`). The runner, before anything is
   written, and the validator refuse with `RunPrerequisiteError("key_conflict")`:
   - two enabled mappings or fan-outs that write one key for different tables;
   - a key the default plan writes, used for a table other than the default plan's table for it.
     This applies whether this plan maps that table, disables it or omits it: a disabled or omitted
     default mapping's key still belongs to its table, because an earlier import may have filled it;
   - a key with an importer prefix (`migration:`, `camp_years:`, `authuser:`).

   A disabled plan mapping writes nothing, so it claims no key: `keysWriting` counts only enabled
   plan mappings, plus the default plan's keys for their own tables. The writer's
   "imported parent" check is key-bound too: a referenced row passes only as a target under a key in
   `keysWriting(parent)` (`parentKeysOf`), not under any key of the org. Codes imported before this
   rule sit under the default key `scholarships:discount_codes`, which is in that set, so they still
   pass. Other owned parents need no write-time check beyond this binding: every remap onto them
   resolves through a key that names only that table.

   Binding a key within one plan does not bind it across runs (Copilot overview on 5a9b11937). One
   run could write bike types under a custom key K, keeping a source column that names a manual code,
   and a later run could claim K for discount codes. A scholarship remapped through K would then name
   that code. So the first write under a key records which table it names. It is an id-map row of
   its own: `source_table` `migration:key_table`, `source_uuid` the key, `target_id` a fixed uuid for
   the table (`tableBindingId`, an FNV-1a hash formatted as a version 8 uuid). Every writer that
   records rows under a plan's key writes it in the same fenced transaction (`bindKey`: the row
   writer, the packing writer, the participation writer). So an empty write binds nothing, and a run
   that lost its lease binds nothing. The row is never removed. The id map's unique key allows one
   binding per key, so a concurrent run that binds first wins, and the other is refused with
   `key_conflict` inside its transaction. A key's table comes from its binding row. Without one, it
   comes from the default plan's table for the key, or from the fan-out's own table for `fanout:<table>`;
   such a key binds on its next write. Otherwise the table is unknown. Before anything is written, the
   runner refuses with `key_conflict` (`assertKeyBindings`) a plan that uses:
   - a key bound to another table;
   - a key bound to a table this release does not know;
   - a key with no known table that already holds id-map rows. Such rows were written before
     bindings existed, and nothing records their table.

   The writer's imported-parent check and finalize read the same binding. A referenced row passes
   only under a key bound to its table. A recorded remap's `owns` must match the binding of its key,
   or finalize does not treat the row as final.

   The member map follows the same rule (Copilot on 1c9f410b0). Children resolve a
   `member_id_to_profile_id` remap through one key. Before this change, the runner read the key named
   by the profiles mapping's source table. The mapping wrote under its `idMapKey`, and a disabled or
   second profiles mapping could also pick the key. So another producer could fill that key with ids
   of its choosing, such as real profile ids, and children took them as members. Now:
   - the member key is the id-map key of the plan's one profiles mapping, enabled or not
     (`memberKeyOf`). A plan with two profiles mappings is refused with `key_conflict`, and its
     member remaps are reported as unowned;
   - the key must name profiles (`memberKeyFor`, before any write). An enabled mapping's key may be
     unbound, because it binds on its first write. A disabled mapping's key must already be bound to
     profiles, by a binding row or as a default key. Otherwise a plan that resolves members is refused,
     and a plan that resolves none reads no key;
   - a plan that maps no profiles reads the default key `profiles` while it names profiles. Otherwise
     no member resolves, and its children are `fk_unresolved`;
   - the run records the key as `memberMapKey`. Finalize treats a row as final only while that key is
     still bound to profiles.

   The reserved auth-user map (`authuser:members`) is read and written by that literal key only, so it
   has no such gap. Requirements recorded before this change keep their recorded `memberMapKey`. For
   the default plan the member key is still `profiles`, so the default plan records the same
   requirements as before.

   Known limit: three prod keys (wafflecamp, read 2026-11-13) have no known table and stay unusable:
   `profile_edit_logs` (79 rows), `account_merge_logs` (17) and `application_messages` (1). An
   importer path that predates the current code wrote them, and their table is unknown. None is a
   target table or a default key, and nothing resolves through them. The other 50 prod keys are 49
   default keys plus the reserved `authuser:members`, so the default plan is unaffected.

## Consequences

- One execute request is one run: it acquires the lease, runs the whole plan (or the "re-run
  incomplete" subset) and releases in `finally`. The wizard does not resume one run across requests,
  and the lease is not held between requests. That is safe because the guarantee the lease gives is
  per-request mutual exclusion, not ownership of a multi-request import:
  - Each table's rows and their id-map entries commit in one fenced transaction (all its 500-row
    chunks: a deferred FK can cross a chunk boundary, so a table is never committed in part). The
    next run skips rows whose id-map entries are recorded. Until playa-0i3qp.11.115 the entries were
    recorded in a second transaction, and a kill between the two duplicated auto-id rows on the
    re-run; that fix lands before this ADR's migration.
  - A different operator's import between two requests is just another idempotent run over the same
    id map. A finalize between them refuses while any source row of the year is still pending.
- **Time budget.** The execute route sets `maxDuration = 300` and derives `EXECUTE_BUDGET_MS` from it
  (60 s short of the limit). The runner checks the budget only before a table starts, so the table in
  progress always finishes and no write transaction is cut. When the budget is spent it starts no
  new table, releases the lease as `done` with `summary.outcome = "budget_exhausted"` and the count
  of tables not started, and adds a run warning that tells the operator to press "Re-run
  incomplete". The next request acquires at once. A large import converges over several requests.
  The budget counts from the moment the request arrives, since the platform limit does: auth, the
  session, the key probe and the lease all spend it. A request whose preflight spent the whole
  budget releases the lease as `failed` with `summary.error = "preflight_budget_exhausted"` and
  answers 503 with that reason, starting no table.
- The budget is checked per table, not per chunk. A per-chunk check would have to commit a table in
  part, and it cannot: the write defers its FK checks to COMMIT (`set constraints all deferred`)
  because a chunk can reference a row in a later chunk (the self-referential profiles FK), so one
  table is one transaction.
- The budget does not bound a single table. A table that alone runs past the platform limit is
  still killed: the tables it committed before stay, and the row stays `running` until the 15-minute stale
  bound passes, unless an operator clears it (point 5) once its heartbeat is 3 minutes old.
- Each import write transaction takes the org FOR NO KEY UPDATE first. It serializes with other
  year-ownership writers and the canonical-event backfill, not with ordinary participation writers,
  which take KEY SHARE.
- The importer's year-event writer also re-reads each row's camp-year mapping under that lock
  (PR 1's write-time recheck), so a concurrent mapping change refuses rows rather than misattributing
  them. With the lease, a concurrent import can no longer cause that change.

## Related

- [ADR-132](./132-event-scope-on-published-contracts.md): importer attribution rules
- [ADR-128](./128-canonical-organization-events-and-participation.md): camp year to event mapping
- `supabase/migrations/20261112153000_migration_runs.sql`
