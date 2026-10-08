# ADR-101: Preserve workflows across the Waffles backend cutover

**Status**: Accepted
**Date**: 2026-10-07

## Context

ADR-095 provides a backend facade, but matching read DTOs does not establish write parity. Waffles also depends on notification timing, signed links, annual state, editable contracts, and original member photos. Moving a caller to a similarly named endpoint can silently change those behaviors.

## Decision

Use member-bound domain operations for authenticated requests. Authorize the actor at the API boundary and scope every shared query and join to the credential's organization. Multi-row state changes commit together; callers cannot select an actor by passing a profile identifier. Legacy implementations remain behind the default `legacy` flag until migration and operational gates pass. A REST failure never invokes the legacy implementation.

Anonymous signed-link workflows are a narrow exception to the member-token factory. Their facades expose only operations authorized by a signed or opaque capability, never an org-only client. The API validates the capability's organization, purpose, target, expiry, and applicable state. The org key alone does not authorize these operations. Cron/webhook system-client restrictions remain in place.

Preserve HTML contract sections in the existing document content with an explicit `format: "html"` marker; unmarked sections remain plain text. Sanitize marked content at rendering boundaries. Strict contract signing renders the PDF before recording acceptance and preserves the signed content snapshot and browser audit metadata. Source URLs, original photos, and pending shelter payer requests have explicit target storage; they are not discarded to fit a superficially similar schema.

Pending payer requests use their own tenant-scoped table. Existing shelter assignments retain their non-null shelter invariant. Importing legacy requests requires an explicit camp year and a distinct resumable ID-map namespace. Contract letterhead is camp configuration and must survive migration with editable sections.

Camp-year operations use the selected or active camp year rather than the server's calendar year. This intentionally fixes the inconsistent pairing of active-year reads with calendar-year writes during next-season planning.

## Consequences

The consolidated API and consumer changes can be reviewed as one dependency chain instead of separate PRs for every domain. The temporary local SDK tarball used for integration must be replaced with the published registry version before the consumer PR ships.

Code completion does not authorize the production flag flip. Source-table reconciliation, identity and storage migration, unresolved suppression/personal-packing preservation decisions, a rehearsal, and the existing dogfood/observation gates remain explicit prerequisites. Personal Google OAuth integrations remain outside the camp-key API boundary.

## Notes (2026-10-07, cutover API fix pass)

These record what the code does after the fix pass on `feat/waffles-cutover-api`. They narrow the decision above; they do not replace it.

- **Interviewer calendar feed tokens are server-only.** The opaque per-interviewer token lives in `public.profile_calendar_feed_tokens` (`profile_id` PK, `org_id`, unique `token`). The table has RLS enabled with no policies, and `anon`/`authenticated` are revoked (migration `20261007130005_waffles_calendar_feed_token.sql`). It is not a `profiles` column, because `profiles_select` is org-wide and `profiles_update` lets a member write their own row. `getInterviewCalendarFeed` resolves the token within the API key's org, then requires the holder to be an `active` `admin` or `super_admin`. The route is `GET /scheduling/feed/{interviewerId}?token=` and needs `applications:read`. This token is separate from the per-camp important-dates feed token (`camp_settings.calendar_feed_token`). The Waffles import copies each source `profiles.calendar_feed_token` into this table (transform `wafw_calendar_feed_token`), so existing subscriptions keep resolving.
- **The base-dues tier is `base_dues`.** Waffles names its base fee tier `base`. The import renames it to `base_dues` (a `value_map` with no fallback), and the base-dues Givebutter selection is resolved through the `fee_tiers` id-map at run time instead of from a UUID typed in up front. PlayaOS's own tiers follow: migration `20261007130009_canonical_base_dues_fee_tier.sql` renames existing `base` tiers and redefines `dues_summary` on `base_dues`, and `resolveTierDues` / `selectFeeTierName` look up `base_dues`. The member-facing tier key (`profiles.selected_dues_tier`, widget tier keys) stays `base`; see the [Phase 3 plan](../plans/waffles-phase-3-migration-plan.md#fee-tier-names-base--base_dues).
- **`email_retries` is the only retry system.** See the note in [ADR-051](051-email-retry-resend.md). Migrated `email_logs` rows are evidence only and import in a terminal status (`legacy_failed`, `legacy_unsent`). The admin delivery/retry tab reads `email_retries`; a single retry only re-queues a row for the retry executor.
- **Refund links survive deletes as unlinked refunds.** `refund_events.payment_id` and `linked_by` are `ON DELETE SET NULL`: a deleted payment sends its refund back to the unmatched inbox.
- **The provider cleanup consumer reads the Givebutter key through a SECURITY DEFINER RPC.** See the note in [ADR-053](053-encrypt-integration-credentials-at-rest-vault.md).
- **Provider and email calls run outside row locks.** Invitation workflows lock the application row twice: once to validate and plan, and again to record. The booking token and the Resend send happen between the two locks, guarded by a delivery receipt claim. Scholarship status changes and deletes call Givebutter before their `FOR UPDATE` transaction. They re-read under the lock and return a conflict if the row moved in between.
- **A definite send failure releases the invitation claim.** That covers a suppressed recipient, a failure before the provider call, a provider 4xx other than 409, and an SMTP response code. An ambiguous failure stays `uncertain`. Admins can release stuck claims with `POST /email/delivery/applications/{applicationId}/release`, which never releases accepted receipts.

## Related

- [ADR-095: Backend facade](095-waffles-playaos-facade.md)
- [ADR-051: Email retry re-send](051-email-retry-resend.md)
- [ADR-053: Integration credentials in Vault](053-encrypt-integration-credentials-at-rest-vault.md)
- [ADR-086: Member token](086-api-member-token-alongside-org-key.md)
- [Public API feature](../../context/intent/feature-public-api-and-embeds.md)
- [Membership lifecycle](../../context/intent/feature-membership-lifecycle.md)
- [Multi-tenancy](../../context/intent/feature-multi-tenancy.md)
- [Migration runbook](../plans/waffles-phase-3-migration-plan.md)
