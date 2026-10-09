# ADR-104: Global self-service account deletion with retained camp history

**Status:** Accepted

**Date:** 2026-10-08

**Context:** Approved Waffles final-cutover design and ADR-096 attribution requirements.

## Decision

The self-service flow deletes the verified person's global Supabase Auth account, not one camp membership. The supported confirmation/retry surface is `https://auth.playaos.app/account/delete`; each camp's `/member/settings/account` links there. Both the page and action verify the current Auth session. No account id is accepted from a browser. Exact typed confirmation and a separate acknowledgement describe the effects across every camp.

Camp owners must transfer ownership first. An active admin may leave only if another approved/active, authenticated, non-deleting administrator remains in each affected camp. The same statuses are used by runtime admin authorization. A database guard takes a camp-specific transaction advisory lock before checking eligible administrators, preventing concurrent replacement administrators from both leaving during cleanup. Preflight takes profiles-first table locks and the same sorted camp advisory locks before creating the marker.

Profiles become inactive, anonymized tombstones. Their ids, org ids, unique referral identifiers and historical attribution remain; the real Auth FK detaches `supabase_user_id` when Auth is deleted. Financial rows, signed agreements and their files, and camp operational/audit history remain attached to the tombstone. Signed/financial/operational history can retain identifying information; the confirmation explicitly says so. No retention period is invented. In particular, dues RESTRICT protection is preserved; paid members remain eligible for deleting their sign-in account.

A service-only `account_deletions` marker contains the global identity, affected profile ids and completion status, without an Auth FK. Both pending and completed markers reject ordinary API member tokens, personal API keys, platform and portal sessions, including JWTs issued before deletion. The Auth deletion page deliberately stays session-only so a reload can retry after membership cleanup. Database guards deny pending membership/owner claims and personal-resource writes. Profile ids in the marker also reject outstanding signed photo uploads after Auth has detached the profiles.

Cleanup removes Storage objects through the Storage API and commits database cleanup **before** invoking GoTrue's admin `deleteUser`. Calling GoTrue while holding profile/global-account locks would deadlock its separate connection's FK actions. Every failure is visible; partial removal of files, unfinished Auth deletion and failure recording completion are distinguished. A failed preflight never creates a marker. A failed cleanup keeps the marker and verified session for an idempotent retry at the independent Auth URL. Auth deletion revokes server sessions; a local sign-out clears the shared browser cookie. An error clearing that cookie is disclosed separately from actual account deletion.

## Audited cleanup coverage

- Profiles: identity/contact/emergency/medical/photo/social/custom/preferences data is scrubbed; role is `member` and status `inactive`. Profiles are never physically deleted and camp rows are never deleted.
- Personal profile children: phone verification, device/push tokens/settings/queues/logs, personal packing and checklists, group/tag memberships, annual travel/ticket responses, personal commitments, calendar feed tokens, exchange codes, refresh-token chains, document reminders, referrals, and broadcast recipients are removed with **both profile and org predicates**.
- Snapshots: queued email copies are removed; member email template variables/address/subject/error, profile-edit changes, security-event metadata, account-merge payloads, check-in notes and application answers/notes/messages/scores/audit payloads are scrubbed. Application shells preserve the FK anchor for signed application agreements. Interview booking tokens are removed; candidate details are scrubbed and confirmed bookings cancelled.
- Personal Google credentials are removed from the row and Vault, preserving secrets referenced by another personal row or an org integration/connection. Camp-owned OAuth/provider connections are retained.
- `global_accounts` removal uses the actual reviewed migrations' cascade tree: account packing items/containers/placements/status, template hides/source joins, catalog submissions/votes, personal API keys, and marketplace listings/images/flags/replies. Other people's personal item copies survive the catalog/container `SET NULL` references. Platform-staff access is removed.
- Storage: Auth-owned objects, normal/legacy profile-owned photo paths, imported profile-photo namespaces, and the actual `STORAGE_BUCKET` marketplace account namespace are removed. Signed agreement buckets are retained and their human ownership metadata detached where necessary. The Storage metadata row itself is never deleted as a replacement for deleting the underlying blob.
- Photo ZIP exports containing the member are invalidated and their generated archive removed, preserving other members' source photographs. Queued/processing exports block preflight until finished/cancelled; a trigger prevents new exports from selecting pending profiles. This avoids an in-flight archive being regenerated after enumeration.

## Operational limits

The API/SDK may roll out before this migration commits. Ordinary authentication checks the marker table's existence on every call, without caching. Only a successful lookup proving migration `20261008190000` has never been recorded allows pre-feature authentication when the table is absent. Once the migration is recorded, a missing marker table fails closed; catalog/history/identity-query errors also fail closed. This compatibility path cannot start deletion: preflight still references the marker inside its transaction before any Storage or Auth cleanup. Deletion remains unavailable until the migration commits, and this staged deployment must not be reported as completed deletion readiness.

Apply the migration and refresh the RLS snapshot before enabling the flow. Auth deployment needs the same database/Supabase project as the portal and a server-only Supabase secret/service-role key. Local-only rollback integration tests exercise the guards, complete production cleanup SQL, retained signed-object ownership, and real Auth FK actions. A separate two-connection concurrency test commits only freshly generated local fixtures and removes them in a finally block; unit tests never delete a live Auth user or live file.

Historical camp content, signed agreements, financial records, external provider/calendar copies, previously downloaded exports, and already-dispatched notifications cannot be represented as erased by this account-deletion flow. Operators must reconcile a network-ambiguous GoTrue response or failure recording completion using the durable marker; the UI does not label those failures successful. A pending marker must not be removed casually: some irreversible personal cleanup may have happened already.

## Related

- [ADR-096: Dues attribution](096-dues-attribution-restrict-fk.md)
- [Authentication intent](../../context/intent/feature-authentication.md)
- [Camp logistics intent](../../context/intent/feature-camp-logistics.md)
- [Multi-tenancy intent](../../context/intent/feature-multi-tenancy.md)
- [Approved cutover design](../superpowers/specs/2026-10-08-waffles-final-cutover-design.md)
