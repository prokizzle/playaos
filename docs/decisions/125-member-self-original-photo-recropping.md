# ADR-125: Member-owned original photo retrieval for recropping

**Status**: Accepted — additive self-service contract.
**Date**: 2026-10-26

## Context

The shared photo editor receives the displayed cropped avatar. The existing download
contract is administrator-only, and its original-photo preference falls back to the
avatar. A member editor cannot use that privilege or claim a fallback is the original.

## Decision

Add `GET /members/me/photo/download-url`, requiring `members:read` and a verified
member token. Resolve the profile exclusively from the authenticated actor and org;
there is no target member parameter or administrator override. Reuse the org-scoped
photo signer with an additive strict-original option (`fallbackToAvatar: false`).
Keep existing administrator download fallback unchanged. Return a short-lived signed
original URL and filename; return 404 for an absent or non-owned original and preserve
authorization/upstream errors. Mark the signed response private and non-cacheable.
Expose this through `members.selfPhotoDownloadUrl` in the public API client.

Add an optional injected `loadOriginalPhoto: () => Promise<string>` to the shared
member photo presentation. The existing headless avatar controller owns loading,
retry, stale-session guards and safe error feedback. Configured loaders must succeed
before the cropper renders; no failure silently selects the displayed avatar.
Keep loading feedback and disabled Save/zoom until the current cropper reports a
usable producer, including after retry; receiving the URL alone is not readiness.
Both URL lookup and cropper image-download failures clear unusable sources and
offer a fresh read retry without enabling Save. Preserve an already in-flight
upload acknowledgment when image loading later reports an error. Cancel,
owner/source changes and unmount discard late reads. Loader-less consumers retain
the existing avatar-edit behavior.

Pass a downloaded source as a URL, not a replacement File. A recrop sends only new
avatar bytes, omitting the original field; selecting a new file retains the existing
exact-original upload behavior. Wafflecamp and BRC inject fresh actor-bound actions,
with no selected-member ID, privileged download call, original-byte Server Action
transport or direct storage lookup. Reads and tests do not activate providers.

## Alternatives

Widening administrator access would couple ordinary profile editing to privilege.
Using the public avatar loses source resolution. Returning an avatar as an original
would hide missing data. Fetching bytes through a Server Action needlessly duplicates
large original files and risks existing body limits. Downloading a URL must not turn
it into a replacement-original upload.

## Verification

Cover missing/invalid tokens, wrong org and actor selection, strict original storage
ownership, missing original, preserved administrator fallback, safe retries, pending
and stale-session behavior, and recrop payload omission. Exercise both camp adapters
with synthetic data only; no real member writes or production access bypass.

## Related

- [Public API and embeds](../../context/intent/feature-public-api-and-embeds.md)
- [Wafflecamp intent](../../apps/wafflecamp/context/intent/project-intent.md)
- [BRC member intent](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md)
- [Camp websites](../../context/intent/feature-camp-websites.md)
- [Membership lifecycle](../../context/intent/feature-membership-lifecycle.md)
- [Decision index](../../context/decisions/061-member-self-original-photo-recropping.md)
- [Original replacement mistake](../../context/knowledge/anti-patterns/downloaded-original-as-replacement-file.md)
- [Three-tier UI](../../context/knowledge/patterns/ui-kit-three-tier.md)
- [Member token contract](086-api-member-token-alongside-org-key.md)
- [Shared portal contracts](122-shared-camp-portal-components.md)
- Beads: `playa-3714n`
