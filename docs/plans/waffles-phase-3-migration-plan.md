# Waffles tenant migration readiness — PLA-1170

Status: implementation incomplete; production cutover not ready. Reconciled 2026-10-07 against the current migration engine and Waffles source types. No production data was changed during this audit.

## Implemented coverage

The durable platform migration wizard has 50 target types and 48 tables in its WAFW seed, not the nine targets described in the earlier proposal. The seed was reconciled against live Waffles introspection on 2026-10-04. It already covers profiles, camp years, applications, payments, refund events, shelters, fee tiers/assignments, the base-dues Givebutter selection, widgets, dates, camp packing categories/items, checklists, tags, documents/signatures, shifts, interviews (including availability overrides), meetings, scholarships with their discount codes, resources, SAP, bikes, email broadcasts and logs, devices, duplicate decisions, configuration, and application audit logs.

Source identity is `profiles`, not `members`. The engine provisions or links target auth users and remaps dependent user references. `vehicle_pass_confirmation` already exists in the target schema. Do not add these again.

Authoritative implementation:

- `apps/platform/src/lib/wafw-default-mapping.ts`: seeded mapping and exclusions.
- `migration-mapping-types.ts`, `migration-runner.ts`, `migration-target-schema.ts`, `migration-execute.ts`: supported targets, ordering, validation, and writes.
- `migration-id-map.ts`: durable source-to-target identities and rerun lookup.
- `waffles-migration-readiness.ts`: inspect warnings for unmapped or disabled suppression, personal packing, refund-event and availability-override sources, including unknown counts. These warnings allow partial rehearsals; they are not proof of complete migration.

## Remaining data preservation gaps

### Email suppression: schema conflict, not an identity import

Waffles `user_profiles` contains email and independent `unsubscribed_at` / `bounced_at` timestamps. It is not a second member table. The current seed explicitly excludes it.

The target `suppressed_addresses` has **UNIQUE(address, org_id)**. Therefore the earlier proposal of two target rows when both timestamps exist cannot work. The migration writer uses conflict-ignore: a naive two-row fanout silently loses one reason. Target email checks suppress by address and org, irrespective of reason; the current writer normalizes addresses with trim/lowercase.

No existing migration provenance field solves this: the id map stores identities, not row payloads; the durable session stores connection credentials and expiry, not source snapshots.

Before implementation, choose and record one lossless approach:

1. One normalized suppression row per address plus a restricted retained source export containing both original timestamps. This preserves the no-mail behavior without changing schema; retention and the export-to-import manifest must be explicit.
2. Add supported structured provenance to the suppression model, then populate it during import.
3. Change uniqueness to include reason and audit all suppression writers/readers, then use two reason-specific rows and durable id-map identities.

Do not use an undocumented JSON string in `reason`, silently choose a timestamp, or enable outbound messages before this gap is closed. Test unsubscribe-only, bounce-only, both, neither, normalized duplicate addresses, existing target suppressions, and reruns.

### Personal packing: source and target concepts differ

Source `pack_bins` carries user, name, transport method (`shipping`, `carrying`, `container`), sort order, year, and timestamps. Target `containers` is global-account-owned; its `type` is a physical container (`hdx_tote`, `suitcase`, `box`, `bag`, `other`). It has no transport/year/order fields. Mapping transport directly into type is invalid.

Source `pack_bin_items` references either a camp item or a custom member item. Target placements reference a canonical item slug, year, container, and global account. Personal items and statuses also use global accounts rather than camp profile ownership. The generic runner currently stamps `org_id` on every target row.

Required work before claiming coverage:

- Apply [ADR-103 D1](../decisions/103-waffles-cutover-open-decisions.md#d1-packing-bins--containers-and-placements-pla-1387): preserve bin names and ownership, drop transport method and sort order, and make containers account-global across years, including empty bins. Record these losses and skipped placements without canonical slugs in the import report; placement years are preserved. This accepted disposition supersedes the earlier requirement to preserve bin transport/order/year metadata.
- Map provisioned auth identities to existing/provisioned global accounts without mixing memberships.
- Migrate custom items into the canonical personal layer; translate source category references and item identities.
- Map statuses, notes, and placements using the original camp year and canonical slugs.
- Resolve whether source placement or status wins if they disagree; validate conflicts before writing.
- Add an explicit global-account target path to the runner rather than weakening org stamping for existing tenant tables.

Copying rows into old `member_packing_items` / `member_custom_packing_items` tables does not establish visible parity: current packing reads the composed personal layer and slug-keyed status.

### Other source tables and external objects

The old list of 16 “new tables” is not a migration instruction. Reconciliation markers and replacement photo-export jobs already exist. Check current target contracts before creating any schema.

| Source | Required disposition/evidence |
|---|---|
| `contract_sections` | Map camp contract content to the supported target; verify signed-document text remains reproducible. |
| `shift_roles` | Preserve role assignments or document an approved mapping to target shift types. |
| `email_filter_presets`, `segment_templates` | Confirm a supported equivalent or an explicit product exclusion. |
| `refund_events` | Mapped; see [Refund events](#refund-events). Reconcile imported refunds against the provider ledger and imported payments in both rehearsals. |
| `notification_reads` | Map to current read-state semantics or explicitly accept reset. |
| `transaction_reconciliation_skipped` | Compare marker keys and org-scoped target before importing. |
| `photo_export_jobs` | Historical temporary jobs need explicit expiry/rebuild disposition; not raw table rename. |
| `givebutter_active_tier` | The `base_dues` selection is mapped to the target base_dues tier's `givebutter_tier_mappings` row; other selections are reported, not imported. See [Base dues provider selection](#base-dues-provider-selection). |
| Givebutter catalogs, integration secrets | Configure the target Givebutter integration (credentials) separately and sync the catalog in PlayaOS; never copy secrets through the mapping plan. |
| `bm_occurrences`, `bm_sync_meta` | Rebuild derived data through supported burn-data sync. |
| `members_backup`, marketplace listings and children | Excluded by existing decisions; do not restore. |

Document/photo storage references need a copy-and-rewrite manifest or a proven retained source-storage arrangement. A successful DB import does not verify that downloads still work.

## Rehearsal and production runbook

1. Capture a restricted source snapshot and full uncapped table counts. Record snapshot time, target org, mapping revision, storage inventory, and exclusion reasons. Keep keys and personal rows outside git, tickets, and logs.
2. Use an isolated branch/snapshot target. Keep outbound email, scheduled jobs, and provider webhook mutations disabled during import. Provision target integration configuration independently: connect the target Givebutter integration before the import, and remove or reconcile any `givebutter_tier_mappings` row already configured for the target base_dues tier (the import fails that table rather than overwrite or ignore it).
   In the map-fields step, enter the source camp year for pending payer requests and for the base-dues Givebutter selection. Create the matching target camp year first.
3. Validate every mapped field and every unmapped nonempty table. Unknown counts are not zero. Resolve suppression and packing gaps above before treating any run as complete.
4. Run the durable wizard. Record auth provisioning/link failures; provide an invite/reset fallback for each unresolved human account. Confirm every member FK and org boundary after execution.
5. Compare per-table row counts and deterministic checksums of normalized business fields. Exclude expected generated/remapped identities from direct comparisons; verify their mappings separately. Preserve original meaningful `updated_at` and booking end times.
6. Repeat on a fresh isolated target and compare results. Also rerun on the first target to prove idempotency. Two green rehearsals require recorded evidence, not unit-test success.
7. Test first-run cleanup and stale-booking jobs against imported data; only genuinely stale rows may change. Test auth, apply, dues, shelters, shifts, bikes, packing, member administration, and document/photo access.
8. Establish a provider delivery boundary and record event IDs/watermarks. Verify Givebutter transaction idempotency and replay behavior. During overlap, one target owns each authoritative financial write; reconcile events received after the source snapshot before switching.
9. Switch the Waffles backend flag only after rehearsals and application/API parity pass. Move Givebutter and Resend destinations to PlayaOS and confirm delivery/retry queues. Keep the source available for rollback and the mobile migration schedule.
10. Watch both Sentry projects for 72 hours and obtain Nick's live dogfood results (PLA-1172). These are operational acceptance criteria, not completed by merging code.

Rollback: stop new target writes and outbound jobs first; capture target-only changes and webhook watermarks; reconcile those changes back to the source before restoring the legacy flag/provider destinations. A flag-only rollback after target writes can lose data. Record the operator and cutover/rollback timestamps. Do not delete either database or revoke source credentials until reconciliation and the mobile migration are complete.

## Completion evidence still required

- [ ] Lossless suppression import and no-mail verification
- [ ] Personal packing/bin/status preservation
- [ ] Remaining source-table and storage dispositions
- [ ] Auth/FK/org integrity and invite/reset fallback
- [ ] Two successful isolated rehearsals with counts/checksums and rerun evidence
- [ ] Webhook delivery boundary, dedupe, replay, and delta reconciliation
- [ ] Cleanup-job verification on imported timestamps
- [ ] Rollback drill including target-only writes
- [ ] Production dogfood and 72-hour incident watch

Related: [ADR-085](../decisions/085-waffles-consumes-the-public-api.md), [ADR-095](../decisions/095-waffles-playaos-facade.md), [packing composition ADR-071](../decisions/071-packing-list-composition.md).

### Document, photo, and payer import mapping

The WAF default mapping preserves `profile_photo_original_path`, document `external_url`, and signature `user_agent` by same-name copy. It renames signature `legal_name` to `signer_name` and `signed_content_snapshot` to `signed_content`; these snapshots remain exact historical evidence. Document `html_content` becomes `content`. Active source documents receive `published_at` from their verified source `created_at` timestamp; required documents set `requires_esignature`. Invalid source publication timestamps block the import rather than inventing a server-clock publication date. Where `contract_sections` exist, the document transform replaces this with ordered editable sections (`id`, `heading`, raw `body`, `format: "html"`, `required: true`), sorted by `sort_order` then source ID. The `app_config` transform merges `camp_name`, `legal_entity`, `logo_path`, `address_lines`, and `contract_footer_text` into `organizations.settings.contractTemplate` as `campName`, `legalEntity`, `logoUrl`, `addressLines`, and `footerText`. It locks the target organization and preserves unrelated settings and contract-template keys. These source fields are explicitly consumed rather than copied into the smaller target `app_config` table. Dry-run marks sections as embedded into documents, not additional target rows.

Pending payer requests are source `shelter_assignments` rows with `status = pending`, null `shelter_id`, and a nonempty `requested_payer_user_id`. They are excluded from target shelter assignments and imported into `shelter_payer_requests`, remapping both people through profiles. Their resume namespace is `shelter_assignments:payer_requests`; ordinary assignment IDs retain their existing namespace. Source pending rows have no year: before executing, the operator must enter the verified source/import camp year (four digits) in the map-fields step, which stores it as a `constant` mapping for target `year`. Validation blocks the default plan until selected; create the matching target camp year first. No year is inferred from the server clock. Filtered row totals remain unknown in the preview until row-level reconciliation.

Reconcile assignment and payer counts separately and rerun against the same snapshot to verify no duplicate requests. Verify imported original-photo downloads, external document URLs, editable HTML section order, and historical signature snapshots. Storage copy/rewrite prerequisites above still apply. This mapping does not resolve the outstanding suppression or packing-bin preservation decisions.

### Important-date identity preservation

Apply the additive `20261007130004_waffles_important_date_identity.sql` migration before rehearsals. The seeded plan explicitly copies `slug` and `is_system` from Waffles to preserve `burn_week` event-phase calculations and admin deletion protection. Both fields are represented in the target schema; existing date rows remain compatible. This does not infer identities for existing target dates. Verify the source-to-target values in both rehearsals before enabling the facade.

### Fee tier names (base → base_dues)

Waffles names its base tier `base`. The PlayaOS base-dues gate, the catalog active tier, and scholarship provider writes all key on `base_dues`, which is the canonical name. The seed's `fee_tiers` mapping therefore renames `base` to `base_dues` with a `value_map` that has no fallback. Every other tier name (`standard`, `supporter`, `patron`, `rv_*`) passes through unchanged. A source with both `base` and `base_dues` for the same year would collide on `fee_tiers_org_name_year_key`. Check for that in the snapshot before importing.

PlayaOS itself used `base` too: the PLA-235 seed created a `base` tier for every org-year, and `dues_summary` only accepted `base`. Migration `20261007130009_canonical_base_dues_fee_tier.sql` makes `base_dues` canonical everywhere:
- it renames each existing `base` fee tier to `base_dues`, except where that org-year already has a `base_dues` row (reported with a NOTICE; reconcile those by hand);
- it redefines `dues_summary` to read `base_dues` (mirrored in `packages/db/src/schema/views.ts`).

The readers moved with it: `resolveTierDues` looks up `fee_tiers.name = 'base_dues'`, and `selectFeeTierName` returns `base_dues`. The member-facing tier key stays `base`: `profiles.selected_dues_tier` (its CHECK allows `base`) and the Givebutter widget tier keys (`DUES_TIER_KEYS`). `feeTierNameFromDuesTierKey` / `duesTierKeyFromFeeTierName` in `contracts/givebutter-widget-keys.ts` translate between the two, and the member dues tier routes store the key, not the tier name.

`fee_assignments.fee_type = 'base'` is a different column (base vs add-on) and is unaffected.

### Base dues provider selection

`givebutter_active_tier` maps to `givebutter_tier_mappings` through the `wafw_base_dues_provider` transform. The target tier is no longer a UUID typed in up front. At run time the transform does the following:
1. It finds the single source `fee_tiers` base row for the operator's camp year (`TableMapping.campYear`, entered in the map-fields step).
2. It resolves that row's imported id through the `fee_tiers` id-map.
3. It verifies the result is this org's active `base_dues` tier for that year.
4. It writes `campaign_id`/`item_id` as text.

Validation blocks the plan until a four-digit camp year is entered. It also rejects an explicit `fee_tier_id` mapping. The run fails the table, before writing, in any of these cases:
- the base tier for that year is missing;
- the base tier has not been imported;
- the base tier is inactive;
- the base tier is not `base_dues` after the rename.

The insert into `givebutter_tier_mappings` is not conflict-ignored. An existing mapping for the target tier fails the table, so the operator can reconcile it. Other source selections (`standard_dues`, `supporter_dues`, `patron_dues`, `rv_30amp`, `rv_50amp`) have no target mapping. They appear as run warnings on the execute step and must be configured in PlayaOS after cutover if they are still used.

### Scholarship discount codes

In Waffles, the Givebutter code is stored on the scholarship itself (`givebutter_discount_code_id`, `givebutter_active`, `givebutter_used`). Its `discount_code_id` was dropped. PlayaOS stores the provider linkage on a `discount_codes` row that the scholarship references. Without that row, used/expire/refresh return 409, and delete leaves a live promo code at Givebutter.

The seed synthesizes one `discount_codes` row per source scholarship (source `scholarships`, id-map `scholarships:discount_codes`, transform `wafw_scholarship_discount_code`) with these values:
- `code` = `promo_code`, unchanged;
- `discount_value` = `discount_amount`;
- `discount_type` is `fixed`, `max_uses` is 1, and `applies_to` is `['base_dues']`;
- `givebutter_discount_code_id` is converted to text;
- `givebutter_campaign_id` comes from the source base_dues selection;
- `is_active` and `current_uses` come from the last synced Givebutter state. A code that was never synced falls back to the scholarship status: active when `assigned`, one use when `used`.

The scholarship mapping then sets `discount_code_id` through that id-map. If any scholarship carries a Givebutter code but the source has no base_dues campaign selection, the table fails rather than create half-linked codes.

`discount_codes.code` is globally unique. A promo code that already exists in the target is conflict-skipped and shows as "already existed" on the execute step; that scholarship imports with no code link. Resolve those before the flip. A code is synthesized even when the scholarship's member is later skipped, because the code still exists at Givebutter.

### Refund events

`refund_events` maps through the `wafw_refund_event` transform:
- the Waffles bigint `givebutter_refund_id`/`givebutter_transaction_id` are converted to text;
- `payment_id` resolves through the `payments` id-map, and stays null (unlinked) when it cannot be resolved, so the refund remains in the admin inbox for linking;
- `linked_by` resolves through the member map.

Source rows that repeat a refund id keep the earliest row and are reported as a run warning. A refund that the PlayaOS webhook has already recorded is conflict-skipped on `(org_id, givebutter_refund_id)` and is never duplicated.

`refund_events.payment_id` and `linked_by` are both `ON DELETE SET NULL`: deleting a payment sends its refund back to the unmatched inbox, and deleting the admin who linked it keeps the link but clears who made it.

### Interviewer availability overrides

`availability_overrides` (date-specific blocks and extra hours) is a same-name table. Its NOT NULL `interviewer_id` resolves through the `interviewers` id-map. An override for an interviewer that was not imported is skipped.

### Email log retry evidence

`email_retries` (PLA-801) is the only retry system in PlayaOS. Migrated `email_logs` keep the following as evidence:
- `template_id`, `template_variables`, `recipient_email`, `error` and `retry_count`;
- a null `sent_at` when nothing was sent.

To keep a migrated log out of every retry path, Waffles `failed` imports as `legacy_failed`, and `queued`/`retrying` import as `legacy_unsent`. Both are terminal. The admin delivery/retry tab reads `email_retries`, not `email_logs`, so these rows never show there and are never re-queued; they stay in `email_logs` as history. A send that never completed in Waffles must be re-sent deliberately after cutover, not by an automatic retry. Every other status (`sent`, `delivered`, `bounced`, `complained`, …) imports unchanged.

### Cutover operator steps (API PR)

These steps come from the cutover API PR. Merging that PR does not perform them. Do steps 1 and 2 when the PR merges. Steps 3 and 4 must be complete before `PLAYAOS_BACKEND=playaos` is set.

1. **Redeploy the `process-queue` Edge function by hand.** Supabase applies `supabase/migrations/*` automatically on merge, but Edge function deploys are manual. Migration `20261007130008_scholarship_discount_cleanup_queue.sql` schedules `process-givebutter_discount_cleanup` every minute. A `process-queue` deploy that predates the `givebutter_discount_cleanup` consumer answers `Unknown queue` (400) to that job.
   - Run `supabase functions deploy process-queue` right after the merge.
   - Confirm the job's runs succeed.
   - Confirm `playaos_givebutter_discount_cleanup_dlq` stays empty.
   
   The consumer resolves the camp's Givebutter key through the `service_role`-only `get_givebutter_api_key` RPC ([ADR-053 note](../decisions/053-encrypt-integration-credentials-at-rest-vault.md)).
2. **Check the Waffles API key scopes.**
   - The org API key used by the Waffles facade must include `applications:read`. These routes need it: the interviewer calendar feed (`GET /scheduling/feed/{interviewerId}`), token booking (`/public/booking/{token}/*`), the scheduling settings and the admin application reads. A key without it gets 403 on all of them.
   - It also needs `emails:write` for the `/email/*` admin writes.
   - Confirm both on the camp's developer keys page before switching any facade domain.
   - Releasing a stuck invitation claim (`POST /email/delivery/applications/{applicationId}/release`): check Resend for the message first. An `uncertain` claim may have been sent, and releasing it lets the next attempt send a duplicate.
3. **Configure Givebutter and the `base_dues` mapping before the flip.**
   - Connect the target camp's Givebutter integration. The credentials go to Vault, never through the mapping plan. With no active integration, scholarship provider writes fail, and cleanup messages fail and dead-letter.
   - Sync the catalog with `POST /admin/givebutter-catalog` `{ "action": "sync" }`. Migration `20261007130010_givebutter_catalog_cron_invokers.sql` adds `cron_givebutter_catalog_sync()` and `cron_givebutter_tier_drift_check()` but leaves them unscheduled. Arm them before the flip with the Waffles schedules (`0 3 * * *` for the sync, `0 13 * * *` for the drift check; the SQL is in that migration's header), or keep running the sync by hand.
   - Confirm the camp's active `base_dues` fee tier has exactly one `givebutter_tier_mappings` row, either imported (see [Base dues provider selection](#base-dues-provider-selection)) or set with `{ "action": "set_active_tier", "tier": "base_dues", … }`.
   - Confirm that `20261007130009_canonical_base_dues_fee_tier.sql` raised no NOTICE for this camp, so its base tier is named `base_dues` (see [Fee tier names](#fee-tier-names-base--base_dues)).
   - Enter both source camp years in map-fields (pending payer requests and the base-dues Givebutter selection).
   - Check the snapshot for promo codes that already exist in the target: `discount_codes.code` is globally unique, so a colliding code imports with no scholarship link.
4. **Move interviewer calendar feed tokens.**
   - Interviewer feed tokens now live in the deny-all `profile_calendar_feed_tokens` table (`profile_id`, `org_id`, unique `token`). The `profiles.calendar_feed_token` column no longer exists. A feed resolves only within the API key's camp, only while the token holder is an active `admin`/`super_admin`, and only for bookings in the active camp year.
   - The seeded plan copies each source token for you: the `profile_calendar_feed_tokens` mapping (source `profiles`, id-map `profiles:calendar_feed_tokens`, transform `wafw_calendar_feed_token`) writes `token` keyed on the resolved profile. It skips profiles with no token, drops malformed (non-UUID) tokens, and keeps only the first profile for a token shared by two, reporting both as run warnings. An interviewer whose token was dropped rotates (`POST /admin/scheduling/settings` `{ "action": "rotate_feed" }`) and re-subscribes.
   - Record which path was taken. Then confirm in both rehearsals that a pre-cutover subscription URL either returns bookings or was deliberately replaced.
