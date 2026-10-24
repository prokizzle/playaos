# ADR-122: Extract live camp workflows behind public component contracts

**Status**: Accepted; document hub and member dashboard extraction implemented.
**Date**: 2026-10-23

## Context

Wafflecamp and BRC share public packages but still maintain overlapping portal
workflows. Source presence is misleading: production backend branches redirect
some Wafflecamp routes before historical local components render. The
[source audit](../plans/shared-camp-portal-parity.md) records reachable workflows,
existing exports, contract gaps, consumer owners and verification requirements.

## Decision

Extract only agreed, reachable workflows into the established `ui` behavior,
`ui-default` neutral presentation and `ui-kit` theme layers. Reuse existing
onboarding, signing, receipts, directory cards, shells and primitives. Preserve
public props/exports additively, including client-entry boundaries.

Shared workflow inputs use public camelCase API contracts and injected async
actions/loaders. Host adapters own session credentials, API calls, legacy record
translation, caching/invalidation, navigation and error reporting. Shared UI
cannot import camp internals or privileged domain/DB packages. API authorization,
onboarding decisions, shift rules and payment status stay authoritative.

Configure routes, copy, sections, provider capabilities, appearance and slots.
Adopt each shared implementation in Wafflecamp before BRC integration. Keep
optional capabilities separate from the current BRC repair and do not activate
providers as an extraction side effect. Prefer cohesive consumer changes over a
mandatory PR per component.

## Rationale and alternatives

Copying historical screens would duplicate dormant behavior and business rules.
Moving complete camp components without adapters would publish camp-specific
types and authentication assumptions. A new generic portal engine would duplicate
existing onboarding and require an unnecessary abstraction. Small public
workflow components preserve the established layers and independent consumers.

## Consequences

Documents/dashboard/profile/shifts have existing public read models. Dues needs
explicit adapter verification; the raw list is not a full workflow. Annotation
source needs supported export/accessibility review, and application events need
a compatible timeline contract. None of these findings authorize an incompatible
public type change or certify production readiness.

## Outcomes

The member document hub is the first extraction. Wafflecamp supplies its existing
authenticated document actions, a legacy-record adapter, and an optional file
renderer slot. Shared signing and receipt components remain the single signing
stack for the new hub. The host refreshes layout/gates after a successful
canonical reload; a saved-signature receipt locks repeat submission while a read
is retried. Production rollout and other extraction tasks remain pending.

Review hardening keeps document cards as stable keyboard-focus fallbacks after
successful signing replaces the original trigger. Embedded previews use
`strict-origin-when-cross-origin`, preserving the origin required by the
[YouTube player](https://developers.google.com/youtube/terms/required-minimum-functionality)
without sending cross-origin path/query details.

The member dashboard extraction follows the same boundary. Shared widgets take
public dashboard data plus explicit presentation requirements, progress and
actions. Wafflecamp retains its established supplemental readiness evaluator in
the host adapter; it is not copied into the kit or substituted for the API-owned
onboarding gate plan. Camp artwork, avatars, photo prompts, dietary information
and referrals remain composition slots. Date-only camp dates and meeting
instants retain their separate host formatting contracts. Production visual and
authenticated acceptance remains separately gated.

Wafflecamp declares the neutral presentation package directly because its
Tailwind source scan names that installed package. A transitive dependency of the
kit does not create the app-local path under pnpm; without the direct dependency,
removing legacy widgets also removes utility candidates such as progress colors.

The ongoing member profile editor uses public camelCase self-profile details and
patches, with host-owned active-year resolution, referrer search and directory
preview. Hidden sections do not write fields. A successful write followed by a
failed canonical reload exposes a read-only retry. Profile gate requiredness
remains API-owned; common options and dietary selection are shared. Interactive
profile, preference and photo workflows have a dedicated client entry, following
the existing onboarding boundary. The host retains the cropper dependency and
original-file transport through injected actions; shared UI owns interaction.
Wafflecamp’s existing server-action upload bridge has a 4 MiB body limit. Its
client adapter caps combined crop/original bytes at 3.5 MiB before the request
and explains the smaller-file requirement; public API photo limits remain
15 MiB original / 5 MiB avatar for hosts with other upload transports.
The old Wafflecamp form stays reachable for admin editing until its separate
extraction. Dormant phone verification is not activated by sharing these forms.

## Related

- [Communications](../../context/intent/feature-communications.md)

- [Wafflecamp member experience](../../apps/wafflecamp/context/intent/project-intent.md)

- [Wafflecamp onboarding adoption](../../apps/wafflecamp/context/decisions/019-api-owned-member-onboarding.md)

- [Audit](../plans/shared-camp-portal-parity.md)
- [Decision index](../../context/decisions/058-shared-camp-portal-components.md)
- [Camp websites](../../context/intent/feature-camp-websites.md)
- [Public API and embeds](../../context/intent/feature-public-api-and-embeds.md)
- [Consumer isolation](../../context/knowledge/patterns/camp-consumer-isolation.md)
- [Three-tier UI](../../context/knowledge/patterns/ui-kit-three-tier.md)
- ADRs [086](086-api-member-token-alongside-org-key.md),
  [102](102-waffles-playaos-oauth-sign-in.md),
  [116](116-api-owned-member-onboarding.md),
  [120](120-camp-sites-in-the-workspace.md),
  [121](121-brc-current-oauth-and-member-identity.md)
- Beads: `playa-3nz`
