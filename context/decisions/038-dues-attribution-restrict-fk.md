# Decision: Protect dues attribution with a RESTRICT foreign key

## Context

`dues_payments.user_id` records which member a dues line belongs to. It kept the legacy
`payment_line_items_user_id_fkey` (ON DELETE SET NULL) from the `payment_line_items → dues_payments`
rename, with no replacement FK. Deleting a profile nulled the attribution, so the admin dues and
scholarships surfaces showed "Unknown" (PLA-1153; WAFW-436).

## Decision

`dues_payments.user_id` gets a `dues_payments_user_id_profiles_fkey` FK to `profiles(id)` with
**ON DELETE RESTRICT**; the legacy SET NULL FK is dropped. The duplicate-profile merge
(`mergeAccounts`) reassigns `dues_payments.user_id` from the duplicate to the primary before
deleting it, so a merge still succeeds and attribution survives.

See [ADR-096](../../docs/decisions/096-dues-attribution-restrict-fk.md).

## Related

- [Feature: Dues and Payments](../intent/feature-dues-and-payments.md)
- [Feature: Membership Lifecycle](../intent/feature-membership-lifecycle.md)
