# ADR-096: Protect dues attribution with a RESTRICT foreign key

**Status**: Accepted
**Date**: 2026-09-28
**Context**: PLA-1153, parity of waffles-admin #601 (`17b87994`). `dues_payments.user_id` records which member a dues line belongs to. It carried the legacy `payment_line_items_user_id_fkey` (ON DELETE SET NULL), left over from the `payment_line_items → dues_payments` table rename, and no replacement foreign key was ever added. Deleting a member profile silently nulled the attribution, so the admin dues and scholarships surfaces rendered "Unknown" (WAFW-436). The duplicate-profile merge path could reach the same state because it deleted the duplicate without moving its dues rows.

## Decision

`dues_payments.user_id` is protected by a `dues_payments_user_id_profiles_fkey` foreign key to `profiles(id)` with **ON DELETE RESTRICT**. The dead `payment_line_items_user_id_fkey` (SET NULL) is dropped.

Attribution must be resolved explicitly before a profile can be removed. The duplicate-profile remediation (`mergeAccounts`) now reassigns `dues_payments.user_id` from the duplicate to the primary inside the same transaction that deletes the duplicate, so a merge still succeeds and the attribution survives.

## Rationale

A dues row is financial history keyed to a person; silently nulling the key loses who owes or paid. `SET NULL` is the right action for a *dependent* field, not for the subject of an attribution column. `RESTRICT` makes the loss impossible at the database boundary and forces the caller to say what should happen, which is what the merge path now does. Other child tables keyed to profiles (`fee_assignments`, `discounts_applied`, `scholarships`) cascade because they are per-member records with no meaning once the member is gone; a dues line is different — it is the transaction that must not lose its owner.

The constraint is added `NOT VALID` and then `VALIDATE`d so existing rows are checked without holding a write-blocking lock for the whole scan.

## Consequences

- Deleting a profile that still has dues rows is blocked by the database. `deleteProfile` / `deleteProfiles` surface a foreign-key failure rather than silently orphaning the row; such members should be merged instead.
- `mergeAccounts` carries dues attribution to the primary before deleting the duplicate.
- The generated Supabase types (`src/types/database.types.ts`) and the Drizzle schema (`packages/db/src/schema/payments.ts`) carry the new constraint name.

## Files

- `supabase/migrations/20260928230000_pla1153_dues_payments_user_id_restrict_fk.sql`
- `packages/db/src/schema/payments.ts`
- `apps/portal/src/app/admin/accounts/merge-accounts.ts`
