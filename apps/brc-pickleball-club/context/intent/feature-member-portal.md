# Feature: BRC member portal

## What

Signed-in club members see their own camp status, preparation progress, profile,
photo, communication preferences, dues and payment history. They can browse
campmates through the camp directory and review or sign published agreements.
The club retains its appearance, navigation and existing member addresses.

## Why

Members need current, trustworthy information and self-service without exposing
another person's private records or mistaking unavailable information for
completed preparation or paid dues.

## Acceptance criteria

- Each private interaction verifies current club membership and acts on the
  API-resolved member, never an authentication subject or browser-selected actor.
- Annual reads and writes use the configured camp year. Missing configuration
  remains unavailable instead of selecting a calendar year. Signing, shelter joins
  and payer decisions recheck current-year selections before writing, including
  when a tab remains open across a year change.
- The home and camp preparation follow the selected event (ADR-132): the link's
`?eventId=`, else the event remembered in this host's own cookie, else the
configured camp year. A camp year with several events asks which event the member
is here for; a malformed or hidden linked event is not found. Preparation writes
use the selected event's year, so completed gates are the ones shown. Dues,
documents and profile still read the configured camp year.
A link's event is remembered only after every home or preparation read under it
succeeded, and only for a member who participates in that event (the bootstrap's
`campYear` is set); a non-participant's link shows the event for that visit only. The home's checklist links to the onboarding of the event whose
gates it showed. While a link's `?eventId=` is in force, the home retry link, the
preparation page's links back home and the Home and Camp preparation nav links
keep it, so a failed read or a click cannot fall back to the remembered event.
- Profile editing preserves explicit clears, year joined, photo originals and
  communication choices; saved writes are confirmed without replay during retry.
- Directory browsing exposes only directory-safe information and respects
  consent; private contact, financial and administrative fields stay private.
  Supported storage photos render within bounded avatars on both directory pages.
  The optimizer and photo projection accept only the configured public storage
  hostname; missing configuration falls back to initials.
- Agreement signatures, saved receipts and published resources retain their
  canonical identities and preparation status is reloaded after signing.
  Signing forwards browser User-Agent and deployment-trusted client IP metadata
  from the server request boundary, never browser-supplied action arguments.
- Balances, history and preparation failures are visible unavailable states,
  distinct from empty records, settled obligations or completed requirements.
- Existing shift queues and signup/cancel behavior remain intact.
- Preparation progress follows the server's selected steps. Members can complete
  all five selected requirements — attendance, account, documents, profile and
  shelter — through the preparation journey. Failed reads remain retryable;
  successful saves advance only after saved progress is confirmed.
- Public pages and integrations remain unchanged. Authenticated staged acceptance,
  credential provisioning, deployment and rollback remain release prerequisites.

## Related

- [BRC identity decision](../../../../context/decisions/047-brc-api-identity.md)
- [Shared portal decision](../../../../context/decisions/058-shared-camp-portal-components.md)
- [Consumer isolation pattern](../../../../context/knowledge/patterns/camp-consumer-isolation.md)
- [Camp website intent](../../../../context/intent/feature-camp-websites.md)
- [Membership intent](../../../../context/intent/feature-membership-lifecycle.md)
- [Directory intent](../../../../context/intent/feature-marketplace-and-directory.md)
- [Member dues](feature-member-dues.md)
- [Member documents](feature-member-documents.md)
- [Member shifts](feature-member-shifts.md)

## Status
- **Created**: 2026-10-24
- **Status**: Build; authenticated acceptance and release remain separately gated.

## Retained original photo (playa-3714n)

Editing an existing profile photo requests a fresh actor-only signed original
URL through the public API. Missing originals and failed reads remain visible
and retryable; configured reads never silently substitute the cropped avatar.
Recropping uploads only the new avatar, preserving the retained original and
unsaved profile edits. No chosen profile ID, admin download or direct storage
credential is used. See [ADR-125](../../../../docs/decisions/125-member-self-original-photo-recropping.md).
