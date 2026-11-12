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
   `source_status_changed`, or `pending` with the count and its org-wide part. `holder` is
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
   it counts in the year when any mapping places it there, not at all when one places it in another
   year, and otherwise once org-wide.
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
     the pending check reads (year columns, `table_id` parents, fan-out targets) and stored as stable
     JSON → the org id (`migration-requirements.ts`). Never removed, so a later run that disables the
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
