# Pattern: API-owned onboarding

## Description
The server selects the next required gate from canonical records. React consumers render shared forms and refetch after a successful mutation. A mutation result alone never grants access.

## When to Use
Camp portals and branded clients that guide a signed-in member through preparation.

## Pattern
Status-only reads return the plan without rendering document content. Bootstrap renders unsigned content only when documents is the selected gate; malformed required content remains blocking at that step.

Read self bootstrap with the member token; keep camp secrets server-side. Pass the snapshot, authenticated mutations, and a fresh snapshot loader into the kit. Use `appearance` and `header` for branding. Handle unavailable reads visibly; retry the read instead of repeating a successful signature.

The default forms have a separate `@playaos/ui-default/onboarding` entry with a preserved client directive. This keeps hooks and signing dependencies out of the server-safe main entry. Advanced form composition uses `OnboardingGateContext.Provider`; its refresh callback must read canonical progress.

Optional name generation is a host action; never fetch an assumed host-relative endpoint inside the shared library. Preserve external URLs through the API/SDK/preview. Resolve legal placeholders server-side at presentation boundaries, never from appearance values or while loading editable templates. Keep signed-copy receipts outside the selected gate so progression does not discard downloads.

Use `readyContent` for the host portal shell and keep the same onboarding component mounted across server layout updates. Supply that shell only when the server plan is ready. The component preserves sharing/confirmation state until its canonical refresh completes. After a successful shelter or decision write, retain a saved receipt and retry only progress reads; do not return to a create form after a read failure.

## Example
From the shared container:

```tsx
const flow = useMemberOnboarding(initialSnapshot, loadSnapshot, onReady);
const nextGate = flow.snapshot.gates.nextGate;
// Render the matching shared form; never recalculate eligibility from fields.
```

From the headless controller:

```tsx
const next = await loadSnapshot();
if (!mounted.current || read !== latestRead.current) return true;
setSnapshot(next);
if (next.gates.nextGate === null) onReady?.();
```

Only the latest read controls loading; active writes have a separate counter that ends before their progress refresh. A newer successful read can therefore unlock its form even if an obsolete request never settles. Mandatory agreement queries include the hosted portal’s `requiresEsignature=true` predicate; informational non-signing waivers do not block entry.

A refresh returns false only when the current read fails; superseded reads finish without changing progress or reporting a failure. Readiness comes from the latest snapshot, never this return value. Native signing dialogs reference their visible heading with `aria-labelledby`. File signing requires a successfully resolved preview URL for the current document; a failed lookup exposes retry and keeps submission disabled. Both button eligibility and the submit handler enforce preview readiness.

## Files Using This Pattern
- `packages/portal-data/src/members/onboarding-gates.ts` — canonical pure planner.
- `services/api/src/routes/v1/member-bootstrap.ts` — self-scoped, uncached reads.
- `packages/ui/src/MemberOnboardingController.tsx` — authoritative refresh and stale-response protection.
- `packages/ui-default/src/onboarding/member-onboarding.tsx` — shared forms and appearance container.
- `packages/ui-kit/src/member-onboarding.tsx` — theme wrapper.

## Related
- [Feature: Member onboarding](../../intent/feature-member-onboarding.md)
- [Decision: API-owned onboarding](../../decisions/056-api-owned-member-onboarding.md)
- [Pattern: Three-tier UI kit](ui-kit-three-tier.md)

## Status
- **Created**: 2026-10-18
- **Status**: Active
