# Waffles ↔ PlayaOS schema and RLS diff (PLA-1177)

**Measured:** 2026-09-10, against live databases.
**Source:** `Waffles Admin` (`exampleprojectrefbbb`, us-east-1) — **Target:** `playa-os` (`exampleprojectrefaaa`, us-east-1)
**Rule:** forward-migrate `playa-os` only (ADR-003). No `migrate down`, no dual-schema.

## Summary

| | Waffles | PlayaOS |
|---|---:|---:|
| `public` tables | 102 | 144 |
| Shared by name | 73 | 73 |
| Only in this DB | 29 | 71 |
| Enums | 9 | 19 |

The gap is far smaller than the raw counts suggest. Of the 29 Waffles-only tables, **11 are completely empty**, one (`bm_occurrences`) is regenerable derived data, and one (`user_profiles`) maps onto an existing PlayaOS table. That leaves a genuinely new schema surface of **16 small tables**, and the entire tenant is on the order of a few thousand rows.

## 1. Waffles-only tables (29)

### 1a. Empty — drop, no migration (11)

`camp_history`, `campaign_email_logs`, `campaigns`, `google_contact_sync`, `rideshare_offers`, `rideshare_passengers`, `rideshare_requests`, `summer_camp_events`, `summer_camp_rsvps`, `webhook_match_audit`, `bm_sync_locks`

All verified `count(*) = 0`. The three `rideshare_*` tables were already marked **drop** by the Phase 0 mesh decision — confirmed empty, so that carries zero data risk. `campaigns` / `campaign_email_logs` being empty means the Waffles campaign feature was never used; it does not need porting.

### 1b. Regenerable — re-sync, do not migrate (1)

| Table | Rows | Size | Disposition |
|---|---:|---|---|
| `bm_occurrences` | 15,149 | 3.6 MB | Derived Burning Man data, rebuilt by the `sync-burn-data` Edge Function. **PLA-1183** ports that function; run it post-cutover rather than copying rows. |

This is 93% of the Waffles-only row volume and it does not need to be migrated at all.

### 1c. Maps onto an existing PlayaOS table (1)

| Waffles | Rows | PlayaOS target |
|---|---:|---|
| `user_profiles` | 971 | **`suppressed_addresses`** |

`user_profiles` is **not** an identity table despite the name — its full column set is `{id, email, unsubscribed_at, bounced_at, created_at, updated_at}`. It is an email-deliverability suppression list. PlayaOS's `suppressed_addresses{id, address, reason, suppressed_at, source_email_id, org_id}` already covers it:

- `email` → `address`
- `unsubscribed_at` → `suppressed_at`, `reason = 'unsubscribed'`
- `bounced_at` → `suppressed_at`, `reason = 'bounced'`
- `org_id` → the Waffles org

> **Migration hazard.** A Waffles row may carry **both** `unsubscribed_at` and `bounced_at`. PlayaOS models one reason per row, so such a row fans out to two `suppressed_addresses` rows. The ETL must handle this explicitly or it will silently drop one suppression reason — a compliance-relevant loss, since dropping `unsubscribed_at` means mailing someone who opted out.

Waffles identity actually lives in `profiles` (1,078 rows), which maps to PlayaOS `profiles` directly. There is no two-profile-table problem.

### 1d. Genuinely new — forward-migrate (16)

| Table | Rows | Notes |
|---|---:|---|
| `pack_bin_items` | 65 | Pack-bin packing feature; needs `pack_transport_type` enum |
| `transaction_reconciliation_skipped` | 28 | Givebutter reconciliation audit — relevant to **PLA-1186** |
| `contract_sections` | 19 | Member contract copy; candidate for `org_content` instead of a new table |
| `givebutter_campaign_items` | 13 | PlayaOS has `givebutter_integrations` / `givebutter_tier_mappings` — **check for overlap before adding** |
| `shift_roles` | 11 | PlayaOS has `shift_types` but no per-shift role rows |
| `givebutter_campaigns` | 9 | Same overlap check as above |
| `email_filter_presets` | 9 | Admin UI convenience state |
| `segment_templates` | 8 | Email segmentation |
| `reminder_settings` | 7 | Candidate for `org_configs` instead of a new table |
| `refund_events` | 4 | Givebutter is ledger of record (ADR-081) — confirm this is not redundant |
| `photo_export_jobs` | 4 | Needs `photo_export_job_status` enum |
| `pack_bins` | 4 | Parent of `pack_bin_items` |
| `bm_sync_meta` | 3 | Sync bookkeeping; likely superseded by `bm_sync_runs` |
| `notification_reads` | 3 | PlayaOS has `notification_log` — check for overlap |
| `members_backup` | 2 | Ad-hoc backup table. **Drop.** |
| `givebutter_active_tier` | 1 | Single config row — candidate for `org_configs` |

**Recommendation:** at least six of these (`contract_sections`, `reminder_settings`, `givebutter_active_tier`, `notification_reads`, `bm_sync_meta`, `members_backup`) should be resolved into existing PlayaOS structures or dropped rather than added as new tables. Adding 16 tables to carry ~180 rows total would be a poor trade. Settle each during PLA-1176 (feature inventory) before writing migrations.

## Column-level deltas (shared tables)

These tables map 1:1 (§1c) but carry columns that do not exist on the PlayaOS side. Carded here so the ETL and any downstream reader (e.g. the SheetDB unified export) does not invent values.

| Waffles column | Waffles table | PlayaOS status | Handling |
|---|---|---|---|
| `vehicle_pass_confirmation` | `member_camp_years` | **absent** | Omitted from the ported SheetDB Members tab. Add a migration before restoring the column; never guess a value. *Recorded 2026-09-17 (PLA-1187).* |

## 2. Enums

Waffles 9, PlayaOS 19, shared 7.

**All 7 shared enums are value-identical except one, where PlayaOS is a strict superset:**

| Enum | Status |
|---|---|
| `app_role` | identical (`applicant\|member\|admin\|super_admin`) |
| `bike_ownership` | identical |
| `payment_status` | identical |
| `scholarship_status` | identical |
| `ticket_status` | identical |
| `transport_mode` | identical |
| `dues_type` | PlayaOS **superset** — adds `tier_dues` |

Every Waffles enum value is already accepted by PlayaOS. **Enum migration is a non-issue** and needs no coercion step in the ETL.

Waffles-only enums, needed only if §1d tables are ported as-is: `pack_transport_type`, `photo_export_job_status`.

## 3. RLS posture (PlayaOS)

| Check | Result |
|---|---|
| Tables with RLS enabled | **144 / 144** |
| Tables with `org_id` | 120 / 144 |
| Org-scoped tables **without** RLS | **0** |
| RLS enabled but **zero policies** | **14** |

Zero policies with RLS on means deny-all for `anon` / `authenticated` (and therefore `rls_client`), and access only via `dbAdmin`, which carries `BYPASSRLS`.

**The 14:**

*Admin-only by design — no action needed:* `bm_embedding_runs`, `bm_embeddings`, `bm_sync_runs`, `circuit_breaker_state`, `platform_staff`, `rate_limits`, `security_events`, `migration_sessions`, `refresh_tokens`, `exchange_codes`, `interview_booking_tokens`, `organizations`

*Flagged for the migration:*

- **`waiver_templates`** (has `org_id`). *Corrected 2026-09-13:* the DustJunkie waiver flow (**PLA-1180**) does **not** read this table. Its agreement text, checkboxes and version are hardcoded vendor constants, now served by `GET /api/v1/bike-rentals/waiver` ([ADR-088](../decisions/088-per-org-integration-config-without-credentials.md)). The table's own access question still stands: if it is reached via `dbRls` it returns nothing. Confirm the access path or add a policy.
- **`org_integrations`** (has `org_id`) — **PLA-1187** (SheetDB) plans to store Waffles org credentials here. Same question. PLA-1180 answered it for DustJunkie: that row is read and written only through `dbAdmin`, carries a non-email `category` and no credentials ([ADR-088](../decisions/088-per-org-integration-config-without-credentials.md)). SheetDB can reuse that row shape, adding Vault because it holds a secret (ADR-053). *Corrected 2026-09-13 (PLA-1181):* Camp List was listed here too. It holds no credential; the app is decommissioned.

These are not necessarily bugs — both are plausibly `dbAdmin`-only — but they are exactly the shape of the deny-all-policy class that shipped three times before (PLA-977/978, ADR-061). Verify with `buildSessionRlsToken` (which omits `org_id`, so `current_org_id()` fails closed) rather than assuming.

**Cross-org deny cases to write** for Waffles-tenant fixtures (admin, member, applicant), per the ticket AC — assert each returns zero rows when the token carries a different `org_id`: `profiles`, `applications`, `dues_payments`, `payments`, `shelter_assignments`, `shifts`, `documents`, `bike_rentals`. *Corrected 2026-09-14 (PLA-1181):* `listings` is dropped from this list because Waffles listings are not migrated (see §5). Camp-scoped listings still need a cross-org deny case, written against synthetic camp listings rather than Waffles data; `packages/db/src/__tests__/listings-grants.integration.test.ts` covers only anon grants today.

## 4. Grants

| Role | Tables with grants | Privileges |
|---|---:|---|
| `anon` | 165 | full DML |
| `authenticated` | 169 | full DML |
| `service_role` | 186 | full DML |
| `rls_client` | 0 direct | inherits `anon` + `authenticated` (ADR-013) |

Broad DML grants to `anon`/`authenticated` are the Supabase default posture; RLS is the actual gate, and §3 confirms it is on everywhere. `rls_client` holding no direct grants is correct and intended — it is a restricted role without `BYPASSRLS`, gaining reach only through role membership.

No grant changes are required for the tenant merge.

## 5. Tenant data volume

Full Waffles tenant, exact counts:

| Table | Rows | | Table | Rows |
|---|---:|---|---|---:|
| `profiles` | 1,078 | | `shelter_assignments` | 165 |
| `user_profiles` | 971 | | `payments` | 115 |
| `dues_payments` | 185 | | `applications` | 105 |
| `shelters` | 102 | | `documents` | 11 |
| `listings` | 7 | | `shifts` | 5 |
| `bike_rentals` | 1 | | `shift_signups` | 0 |

**Implication for Phase 3 (PLA-1170).** The tenant is a few thousand rows, not millions. A full rehearsal should run in seconds, which makes the "two successful rehearsals with per-table row counts + checksums" AC cheap to satisfy and repeat. The risk in Phase 3 is **correctness of the ID map**, not volume or migration window. Size the ticket's effort accordingly — the hard part is auth-user mapping and FK integrity, not throughput.

**`listings` is not migrated** (decided 2026-09-13, PLA-1181).

- **What stays behind:** the 7 `listings` rows, their child tables (`listing_images`, `listing_replies`, `listing_flags`) and the `listing-images` storage bucket.
- **Why:** they are Camp List leftovers. The onboarding wizard wrote them into a table nothing has read since 2026-03-10.
- **Retention:** the PLA-1173 snapshot keeps them.

## Open questions for PLA-1176

1. Do `givebutter_campaigns` / `givebutter_campaign_items` / `givebutter_active_tier` duplicate PlayaOS `givebutter_integrations` + `givebutter_tier_mappings`? If so, map rather than add.
2. Does `notification_reads` duplicate `notification_log` semantics?
3. Should `contract_sections`, `reminder_settings`, `givebutter_active_tier` become `org_content` / `org_configs` rows instead of tables?
4. Is `refund_events` redundant given Givebutter is ledger of record (ADR-081)?
5. Confirm `members_backup` is disposable before dropping.

## Method

Every figure above came from live `information_schema` / `pg_catalog` queries against both projects on 2026-09-10, not from repo schema files. Row counts for tables whose `pg_class.reltuples` read `-1` (never analyzed) were re-derived with exact `count(*)`; the stale planner estimate for `user_profiles` (841) differed from the true count (971), so estimates were not trusted anywhere in this document.
