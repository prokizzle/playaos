# Anti-pattern: Treating a retrieved original as a replacement upload

## Problem

A crop editor may use File versus URL input to distinguish a newly selected
original from an existing stored photo. Turning a downloaded original into a
File can accidentally replace the stored original during an avatar-only recrop.
An administrator download method is also not a member-self access contract.

## Use instead

Retrieve the original through the verified actor's self-service API. Pass its
short-lived URL to the cropper and omit original bytes when saving the new
avatar. Preserve the exact File only when the person chooses a replacement.
Do not silently substitute the avatar when a configured original load fails.

## Related

- [ADR-125](../../../docs/decisions/125-member-self-original-photo-recropping.md)
- [Three-tier UI](../patterns/ui-kit-three-tier.md)
- [Public API](../../intent/feature-public-api-and-embeds.md)

## Status

- **Created**: 2026-10-26 (Phase: Learn)
- **Status**: Active
