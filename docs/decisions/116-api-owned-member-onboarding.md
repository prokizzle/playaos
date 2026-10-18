# ADR-116: API-owned member onboarding with shared gate components

## Status
Accepted — 2026-10-18. Requested during Wafflecamp candidate acceptance.

## Context
Waffles currently rebuilds its onboarding decision tree from bootstrap facts in its member layout. Signed agreements can remain behind a stale layout, and the hosted portal carries a separate decision tree. Camps should customize presentation without reimplementing completion rules.

## Decision
PlayaOS owns an ordered, self-scoped onboarding plan. Add `GET /api/v1/members/me/gates` and include the same plan in member bootstrap. Return ordered step states, `nextGate`, `remainingCount`, and `totalCount`; include unmet profile requirements and document counts needed by shared forms. Resolve identity from the authenticated member token and camp key, never a caller-supplied profile ID.

Infer completion from canonical records: attendance, the existing dismissible account-setup acknowledgement, published active document signatures, profile/travel fields, and shelter assignment or wizard acknowledgement. Do not introduce a generic mark-gate-complete endpoint or a duplicate completion table. Existing authenticated mutation endpoints remain the write boundary. Preserve applicant bypass and current camp-year/attendance policy; password creation is not mandatory for OAuth members.

Shared components follow ADR-005: headless sequencing/refresh behavior in `@playaos/ui`, default forms and container in `@playaos/ui-default`, and themed exports/appearance in `@playaos/ui-kit`. The kit follows the API's `nextGate`; it must not recalculate eligibility or completion from client fields. Status reads do not render document content. Bootstrap includes renderable unsigned documents only at the selected documents gate; malformed required content still fails closed there without blocking earlier attendance/account steps. Successful writes trigger a fresh API snapshot. Failed writes/reads remain visible, and neither errors nor optimistic local flags unlock the portal.

Components take authenticated transport/actions as props so Next server actions and browser member-token clients can both use them. Never pass a camp secret or confidential OAuth secret into browser props. Brand customization covers camp artwork/logo, copy, classes, and named slots. Default attendance, account, document, profile and shelter components live in the shared packages; Waffles wires its existing facade-backed actions and brand configuration. The document renderer preserves explicit legal review, drawn signatures, and signed-copy behavior.

Keep the legacy production backend working until cutover. Its existing onboarding path may remain isolated behind `PLAYAOS_BACKEND=legacy`; the PlayaOS path must not fall back to legacy completion rules if the API is unavailable or malformed.

## Rationale
A canonical API plan makes web, hosted portal, and future mobile consumers agree on next steps. Shared forms and refresh behavior prevent each camp from rebuilding the same state machine while preserving camp character. Inferred completion respects real signatures and prevents an acknowledgement from bypassing legal requirements.

## Alternatives
- Fix only route-cache invalidation: necessary for the current UI, but retains duplicate business rules.
- Store arbitrary gate-complete booleans: rejected because they drift from real records and could bypass signatures.
- Put business rules in the UI kit: rejected because non-React clients and API consumers would disagree.
- Send org credentials to browser components: rejected; existing authenticated action/member-token transports are sufficient.

## Rollout and validation
Use two coordinated PRs: one PlayaOS PR for API, SDK, shared UI and package versions; extend the existing Waffles PR #662 for consumption and branding. Publish packages from the merged backend revision, deploy the API, then upgrade/deploy the candidate. Keep its canonical callback/app origin and zero scheduled jobs.

TDD covers ordered plans, active year and tenant identity, already-signed agreements, final-signature advancement, failed mutation/refetch, out-of-order responses, appearance overrides, and Waffles rendering only the server-selected gate. Build affected packages, root, API and portal apps; run full tests/typechecks/lint before pushing. User acceptance must confirm the live candidate advances without re-signing existing documents.

## Related
- [ADR-005: Three-tier UI kit](005-ui-kit-three-tier-architecture.md)
- [ADR-085: Waffles consumes the API](085-waffles-consumes-the-public-api.md)
- [Feature: Member onboarding](../../context/intent/feature-member-onboarding.md)
- [Pattern: API-owned onboarding](../../context/knowledge/patterns/api-owned-onboarding.md)
- [Context decision](../../context/decisions/056-api-owned-member-onboarding.md)

## Outcomes
Local verification passed: 11,403 reviewed full-suite tests, 158 shared UI tests, workspace typechecks, Biome with zero errors, and API/portal/platform/root production builds. The production portal build caught an RSC boundary issue; a dedicated client entry fixed it without marking the server-safe utility barrel as client-only. Publication and Waffles candidate acceptance remain rollout checks.

Review outcomes: preserve external-only legal URLs end to end and resolve placeholders server-side with the canonical org/year in both preview and strict PDF rendering. Editable sections retain their original tokens. Inject optional shelter-name generation through actions, hide it when unavailable, guard all search results/errors/loading with generations, and expose signed-copy downloads outside the active gate. No additional business completion flag is introduced.

The `readyContent` outlet preserves the same onboarding component across server-rendered layout updates. A newer server-ready prop cannot dismiss an in-progress sharing/confirmation screen; a fresh API read controls the transition into the supplied portal content. New pending server data prompts a canonical read rather than trusting a stale prop. Saved shelter creation and request decisions retain their success receipt if progress refresh fails, so retries only read status. Existing-payer lookup does not mark the wizard done (covered by the existing transactional test); joining must succeed before that path can complete.
