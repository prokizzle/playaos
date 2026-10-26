# ADR-126: Bound, org-scoped administrator photo uploads

**Status**: Accepted
**Date**: 2026-10-26
**Context**: The live portal administrator member detail has no photo replacement control. Its Server Actions retain the framework's default 1 MB body limit, below the existing 5 MiB photo limit.

## Decision

Add a portal-only directory-photo upload control. Bind the resolved target profile ID
to both actions with `.bind(null, profile.id)`. Each action independently calls
`requireFullAdminContext`, matching existing member-profile mutations, and resolves
all camp identity from that guard. Ordinary members, scoped admins and developer
flags alone cannot mutate member photos.

Authorize the target by profile ID and org before issuing a signed upload through
`createProfilePhotoUploadUrl`. The browser PUTs the validated image directly to
storage; it never sends image bytes through a Server Action. Commit through
`setProfilePhoto`, whose scoped transaction and key/type/size checks remain
authoritative. Omit `originalKey` so directory-photo replacement preserves the
retained original. No new cropper or original replacement capability is added.

The client holds a synchronous operation lock and ignores results for an obsolete
target or unmounted control. Only a successful commit updates the displayed photo.
Keep a member- and attempt-scoped save receipt outside the source-session remount
boundary. A successful acknowledgment survives revalidation to its exact committed
URL, whether refreshed props arrive before or after the action response; unrelated
source changes and newer attempts cannot inherit that success.
After a completed PUT, saving retries reuse the uploaded key rather than repeat
upload. Do not delete that key after an uncertain commit response: it may already
be referenced. Use portal cache invalidation helpers after successful saves.

## Alternatives

Direct multipart Server Action upload conflicts with the default body limit.
Raising the global limit or adding another transport endpoint is unnecessary.
Reusing the self-photo action would modify the administrator's own profile.
Layout access or scoped administrator status is not authorization to replace
identity photos (ADR-077).

## Verification

Cover full-admin and org rejection before storage grants, target binding, invalid
metadata/files, original-field omission, commit failures, upload/save ordering,
retry, duplicate events and obsolete targets. Use synthetic storage and callbacks;
no real member or provider writes.

## Related

- [Admin action authorization](077-admin-server-action-authorization.md)
- [Member photo contracts](125-member-self-original-photo-recropping.md)
- [Decision index](../../context/decisions/062-portal-admin-member-photo-uploads.md)
- [Membership lifecycle](../../context/intent/feature-membership-lifecycle.md)
- [Authentication](../../context/intent/feature-authentication.md)
- [Server Action pattern](../../context/knowledge/patterns/server-action-authorization.md)
- Beads: `playa-lin-pla-1088`
