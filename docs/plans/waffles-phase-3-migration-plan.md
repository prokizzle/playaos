# Waffles tenant merge — Phase 3 migration plan (PLA-1170)

**Status**: proposed · awaiting review before implementation
**Date**: 2026-10-01
**Inputs**: [waffles-tenant-schema-diff.md](waffles-tenant-schema-diff.md) (PLA-1177), [waffles-feature-freeze.md](waffles-feature-freeze.md) (PLA-1176), [waffles-phase-1-closure.md](waffles-phase-1-closure.md), [PLA-209 durable migration sessions](../superpowers/specs/2026-07-08-pla-209-durable-migration-sessions.md), [PLA-829 field-mapping design](../superpowers/specs/2026-06-23-migration-field-mapping-design.md)

## Scope

Phase 3 migrates the Waffles tenant into the canonical PlayaOS DB as `org_id = <waffles>`, with
rollback = "stay on the old project". A generic org-import wizard already exists and is the vehicle:

- `apps/platform/src/app/orgs/[orgId]/migration/*` — `connect → map-fields → inspect/dry-run → map-users → execute → verify`.
- `migration-session.ts` (durable DB-backed sessions, PLA-209), `migration-runner.ts` (FK-ordered
  core, PLA-837), `migration-id-map.ts` (`migration_id_map`, PLA-836), `migration-execute.ts`
  (PostgREST read + Drizzle write + auth provisioning, PLA-838).
- **Current target coverage: 9 tables** — `profiles`, `applications`, `member_camp_years`,
  `payments`, `dues_payments`, `shelters`, `shelter_assignments`, `fee_assignments`,
  `discounts_applied` (`TargetTableName` / `TARGET_ORDER` / `TARGET_TABLES`).

Phase 3 extends this to the full tenant and adds the rehearsal, rollback and dual-write halves.

## Why this is cheap (schema-diff §5)

The tenant is a few thousand rows, not millions: `profiles` 1,078 · `user_profiles` 971 ·
`dues_payments` 185 · `shelter_assignments` 165 · `payments` 115 · `applications` 105 · `shelters`
102 · `documents` 11 · `listings` 7 · `shifts` 5 · `bike_rentals` 1 · `shift_signups` 0.

A full rehearsal runs in **seconds**. The risk is **ID-map correctness**, not volume or window — the
hard part is auth-user mapping and FK integrity. `bm_occurrences` (15,149 rows, 93% of Waffles-only
volume) is **not migrated** — it is rebuilt post-cutover by the `sync-burn-data` Edge Function (PLA-1183).

## ID-map decomposition

For each domain: source → target, ID strategy, FK remaps, special handling. Identity first, then
membership (already wired), then the new domains.

### Identity

| Source | Rows | Target | ID strategy / notes |
|---|---:|---|---|
| `auth.users` (source project) | — | `auth.users` (target project) | **Done (PLA-1307):** the `auth_provisioned` id strategy provisions/links a target auth user for **every** member (id preserved when free, else linked by email) and keys `profiles.id` on the resolved id. Idempotent via id-map key `authuser:profiles`. **Invite-reset fallback doc still pending** for members whose email cannot be provisioned (AC "Auth users imported or invite-reset fallback documented"). |
| `profiles` | 1,078 | `profiles` | **Done (PLA-1307):** `idStrategy: auth_provisioned` → `profiles.id` = the **resolved target auth id** (source `profiles.id` preserved when free, else the linked existing user), with every child `*_user_id` remapped to it. The seed now targets the live `profiles` source (no two-profile-table problem — `user_profiles` is *not* identity, see below). |
| `user_profiles` | 971 | `suppressed_addresses` | **Fan-out, not identity.** Columns `{id, email, unsubscribed_at, bounced_at, …}` are an email suppression list. `email→address`; `unsubscribed_at→suppressed_at, reason='unsubscribed'`; `bounced_at→suppressed_at, reason='bounced'`; stamp `org_id`. **Hazard:** a row with *both* timestamps fans out to **two** rows — the ETL must not silently drop one reason (dropping `unsubscribed_at` = mailing an opted-out person). |

### Membership — already wired (9 tables)

`applications`, `member_camp_years`, `payments`, `dues_payments`, `shelters`, `shelter_assignments`,
plus the `fee_assignments` / `discounts_applied` fan-outs. Insert order and dedup keys are already
encoded (`applications (user_id, year)`, `member_camp_years (user_id, year, org_id)`,
`payments.givebutter_transaction_id`, `dues_payments.givebutter_ticket_id`,
`shelter_assignments (shelter_id, user_id)`). No change beyond confirming the seeded column map
against live introspection.

### New domains — extend the wizard

| Source | Rows | Target | Notes |
|---|---:|---|---|
| `documents` | 11 | `documents` | read-only on v1 today (`GET/POST/PATCH/DELETE /documents`) — migrate rows + FK to profiles |
| `shifts` · `shift_signups` | 5 · 0 | `shifts` · `shift_signups` | `shift_signups` is empty — migrate the `shifts` rows only |
| `bikes` · `bike_rentals` | — · 1 | `bikes` · `bike_rentals` | one rental row; fleet CRUD on v1 |
| packing (`pack_bins`, `pack_bin_items`, + personal/camp layer) | 4 · 65 · … | packing tables | see §New-tables; `pack_bin_items` needs the `pack_transport_type` enum |
| webhooks | — | — | **not a data copy** — see §Dual-write. The `webhook_match_audit` source table is empty (drop). |

### Waffles-only tables — 29, disposition

| Bucket | Count | Handling |
|---|---:|---|
| Empty (drop, no migration) | 11 | `campaigns`, `campaign_email_logs`, `camp_history`, `google_contact_sync`, `rideshare_*` (3), `summer_camp_events`, `summer_camp_rsvps`, `webhook_match_audit`, `bm_sync_locks` |
| Regenerable (re-sync) | 1 | `bm_occurrences` → rebuilt by PLA-1183, not copied |
| Maps to existing table | 1 | `user_profiles` → `suppressed_addresses` (§Identity) |
| Genuinely new | 16 | see below |

The **16 genuinely-new tables** carry ~180 rows total. The schema-diff recommends at least six be
resolved into existing structures or dropped rather than added (`contract_sections`, `reminder_settings`,
`givebutter_active_tier`, `notification_reads`, `bm_sync_meta`, `members_backup`). **Prerequisite:**
finalize the port-or-drop disposition for each of the 16 before writing forward migrations
(partially settled: `givebutter_active_tier` → drop, PLA-1212/1186 own the givebutter reconciliation;
`members_backup` → drop). Any table kept must forward-migrate with the `pack_transport_type` /
`photo_export_job_status` enums.

### Column-level delta

| Column | Table | Handling |
|---|---|---|
| `vehicle_pass_confirmation` | `member_camp_years` | absent in PlayaOS. Add a forward migration before restoring; never guess a value (PLA-1187 note). |

Enums are a **non-issue**: all 7 shared enums are value-identical except `dues_type`, where PlayaOS
is a strict superset. No coercion step.

## Extension work (code)

1. **Widen `TargetTableName` + `TARGET_ORDER` + `TARGET_TABLES`** to the new domains (documents,
   shifts, shift_signups, bikes, bike_rentals, packing tables, and any kept new table).
2. **Update the seeded WAFW plan** to the live source — **done for the 7 core tables (PLA-1307):**
   same table/column names + `org_id` stamps + `auth_provisioned` identity. Still open: the
   `user_profiles → suppressed_addresses` fan-out with the dual-reason rule, `fee_assignments`
   (needs a `fee_tiers` mapping), and `discounts_applied`.
3. **Add the `user_profiles` fan-out transform** as a named transform (not free-form), with a test
   for the both-timestamps case.
4. **Forward-migrate the kept new tables** (schema only) before the ETL references them.

## Cross-cutting acceptance criteria

| AC | How |
|---|---|
| Dual-write webhooks | Waffles webhooks (`givebutter`, `resend`/`ses`) land on playa-os; old project goes read-mostly. Givebutter receivers already idempotent on `transaction.id` (`payments.givebutter_transaction_id` unique) — verify, don't re-derive |
| Two rehearsals, row counts + checksums | branch/snapshot DB; per-table `count(*)` + checksum (`md5(string_agg(...))`). Cheap at this volume — run on every plan change |
| Rollback runbook | rollback = point DNS/config back at the old project; write the steps + who owns the flag flip |
| Exclusions | `listings` (7) + `listing_images`/`listing_replies`/`listing_flags` + `listing-images` bucket **not migrated** (PLA-1181); `camp_settings.camp_list_url` not migrated; the 11 empty tables dropped |
| Cron jobs on imported rows | `cron_draft_cleanup` (02:00) hard-deletes drafts >30d; `cron_stale_bookings` (03:00) expires past bookings. Preserve meaningful `updated_at`/`ends_at`, or the rehearsal confirms the first post-import runs touch only genuinely-stale rows (PLA-1185) |

## Open questions before implementation

1. **Finalize the 16-table disposition** (port-or-drop) — the unresolved ones block forward
   migrations. Carry this as a checklist on the ticket.
2. ~~**Reconcile source identity-table naming** (`members` in the seeded plan vs `profiles` measured
   live)~~ — **done (PLA-1307).**
3. **`user_profiles` dual-reason fan-out** is compliance-relevant — spell the rule (both timestamps
   → two rows) and test it explicitly.
4. **Webhook dual-write mechanics** — sequence the cutover so no webhook delivery is double-counted
   or dropped during the overlap window.

## Definition of done

Mirrors PLA-1170 acceptance criteria:

- [ ] ID map covers users, profiles, applications, payments, shelters, shifts, bikes, packing, documents, webhooks
- [ ] Auth users imported or invite-reset fallback documented
- [ ] Dual-write: webhooks land on playa-os; old project read-mostly
- [ ] Two successful rehearsals on a branch/snapshot DB with per-table row counts + checksums
- [ ] Rollback runbook written
- [ ] Givebutter receivers idempotent on `transaction.id`
- [ ] `listings` + children + bucket, and `camp_settings.camp_list_url`, not migrated
- [ ] Cron jobs act on imported rows without touching non-stale data

## Related

- [Waffles ↔ PlayaOS schema and RLS diff](waffles-tenant-schema-diff.md)
- [Waffles ↔ PlayaOS feature freeze](waffles-feature-freeze.md)
- [Waffles tenant merge — Phase 2 decomposition](waffles-phase-2-decomposition.md)
- [ADR-085: waffles-admin consumes the public API](../decisions/085-waffles-consumes-the-public-api.md)
- [ADR-089: node scheduled jobs invoked by pg_cron](../decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md)
