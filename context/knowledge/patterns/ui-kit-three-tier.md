# Pattern: UI Kit Three-Tier

## Description

UI primitives are layered: `@playaos/ui` (headless) → `@playaos/ui-default` (DaisyUI base) →
`@playaos/ui-kit` (PlayaOS-branded). Portal code imports from `@playaos/ui-kit`.

## When to Use

Building or changing shared UI.

## Pattern

Behaviour and accessibility live in the headless tier; visual defaults in the middle tier;
branding at the top. Consumers import only the top tier.

Contracts worth knowing: `Field`'s `htmlFor` is required at the type level; `PageHeader` wraps
`title` in an `<h1>` (do not pass your own); `Card` exposes per-slot className props.

After editing kit source, rebuild so consumers see new types:
`pnpm --filter @playaos/ui --filter @playaos/ui-default --filter @playaos/ui-kit build`.

### Manual interview time and submission state

The scheduler resolves local input in its configured timezone before producing
absolute ISO instants. Reject daylight-saving gaps and overlaps rather than
guessing an offset. Use elapsed duration after resolution. Subscribe to form
pending state for rendered controls, and read current state at submit entry to
guard same-tick attempts. Hosts coordinate their sibling actions with the same
loading state. Preserve drafts and show a safe error for rejected callbacks.
See [ADR-124](../../../docs/decisions/124-manual-interview-time-resolution.md)
and [membership lifecycle](../../intent/feature-membership-lifecycle.md).

### Member dashboard composition

The shared dashboard takes public display data and explicit readiness items,
percentages and next-action content. The host supplies labels, destinations and
optional modules; shared presentation never derives eligibility from raw profile
or payment fields. Wafflecamp preserves its supplemental readiness mapping in
its adapter, separately from the API-owned portal-entry gate plan. Keep avatars,
artwork and camp-only prompts in slots. Format date-only camp dates separately
from timezone-aware meeting instants. A failed dashboard read must propagate or
render unavailable rather than synthesize a successful empty dashboard.

See the [shared presentation](../../../packages/ui-default/src/member-dashboard.tsx)
and [Wafflecamp adapter](../../../apps/wafflecamp/src/app/(portal)/member/dashboard/dashboard-widgets.ts).

Consumers must directly declare public UI packages referenced by their Tailwind
`@source` paths. pnpm does not flatten transitive dependencies into the app’s
`node_modules`; an absent scan path can silently lose styles after legacy markup
is removed. Check the production CSS in a browser, not only component tests.

### Interactive profile workflows

`@playaos/ui-default/profile` and `@playaos/ui-kit/profile` preserve their client
boundary through the build. Profile data and patches use public camelCase
contracts; the host supplies actor-bound save/load actions, active year, referrer
search, directory preview and cropper rendering. Host client adapters unwrap
serializable server-action results into rejected promises; uncaught server
exceptions are sanitized by production Next.js and cannot carry field feedback.
A successful save followed by a failed read retries only the read. Keep write
mutexes separate from stale-read tracking so a new canonical snapshot can unlock
the form without waiting for an obsolete read. Common dietary choices and
selection behavior are shared with onboarding; gate requiredness stays with the
API. Original photo bytes and cropped avatar bytes remain separate in transport.

### Original photo sources

Inject an actor-bound `loadOriginalPhoto` URL loader for existing-photo edits.
Headless editing owns pending, retry and stale-session behavior; the cropper
renders only after a configured loader succeeds. Track current-session crop
readiness separately from URL arrival; Save and zoom remain disabled until the
cropper supplies a usable producer. A cropper download failure
clears that source and exposes a fresh read retry; stale ready/save callbacks
cannot enable writes, and an in-flight upload acknowledgment still reconciles.
Never silently treat a cropped
avatar as a missing original. Keep retrieved sources as URL strings so saving a
new crop omits original bytes. A newly selected File remains the replacement
original. Avoid the [downloaded-file provenance mistake](../anti-patterns/downloaded-original-as-replacement-file.md). See [ADR-125](../../../docs/decisions/125-member-self-original-photo-recropping.md),
[API intent](../../intent/feature-public-api-and-embeds.md),
[camp intent](../../intent/feature-camp-websites.md) and
[membership intent](../../intent/feature-membership-lifecycle.md).

### Member shift schedules and actions

`MemberShiftSchedule` and `MemberShiftOpportunityCard` remain server-safe display
exports. Supply public schedule data and an explicit camp-local `today` date;
never derive the operating year from that clock. Opportunity occupancy is a
host projection, excluding canceled/queued records; unknown capacity stays
unknown rather than becoming an unlimited-slot claim.

`@playaos/ui-kit/shifts` preserves the interactive client boundary. Its headless
controller takes the host's canonical own-signup state and explicit capability
flags. `canSignup` gates both signup and waitlisting; `canWaitlist` describes the
selected API protocol, not an independent eligibility grant. Capture member and
shift identity across writes, retain acknowledged receipts through failed or
superseded reads, and retry reads without replaying successful mutations. Host
server actions serialize errors; client adapters reject with the safe result
message and request a route refresh after canonical readback.

See [shift intent](../../intent/feature-shifts-and-labor.md), the
[transport anti-pattern](../anti-patterns/self-signup-via-admin-assignment.md)
and [occupied-capacity anti-pattern](../anti-patterns/queued-signups-as-filled-slots.md).

### Appearance packs

The member document hub is exported from `@playaos/ui-default/onboarding` and
`@playaos/ui-kit`. Supply `MemberDocumentPage`, authenticated actions and a fresh
`loadPage` callback. `onRefresh` lets the host refresh its gate/layout after the
canonical document read succeeds. The optional `renderFilePreview` slot retains
a host's Office/PDF renderer without adding that dependency to the shared kit.
The hub reuses signing and receipt components from onboarding; a saved receipt
prevents duplicate submission during failed status reads but never sets canonical
completion itself.

Branding beyond PlayaOS's own palette ships as a **token pack**, not a component fork. A pack is a
CSS file under `packages/ui-kit/src/appearance/` that declares a DaisyUI `@plugin "daisyui/theme"`
block and overrides the `--playaos-*` variables under a scoped selector, so the kit's branded
wrappers re-skin without any component change. The first is `waffles.css` (PLA-1190), applied with
`data-theme="waffles-light"` / `"waffles-dark"` or `data-playaos-appearance="waffles"`. Keep a
snapshot test alongside the pack (see `waffles.test.ts`) covering every brand token the kit reads.

## Example

```tsx
import { Card, PageHeader, Field, Input } from "@playaos/ui-kit";

<Card title="Add a member">
  <Field htmlFor="email" label="Email">
    <Input id="email" name="email" type="email" />
  </Field>
</Card>
```

## Files Using This Pattern

- `packages/ui/**`, `packages/ui-default/**`, `packages/ui-kit/**`
- `packages/ui-kit/src/appearance/waffles.css` — Waffles token pack (PLA-1190)
- `apps/portal/src/**` — consumers

## Related

- [Decision: Shared portal components](../../decisions/058-shared-camp-portal-components.md)

- [Decision: Tech Stack](../../decisions/001-tech-stack.md)
- ADRs: [005](../../../docs/decisions/005-ui-kit-three-tier-architecture.md), [006](../../../docs/decisions/006-ui-kit-dogfooding-strategy.md), [084](../../../docs/decisions/084-waffles-is-a-first-party-tenant.md), [085](../../../docs/decisions/085-waffles-consumes-the-public-api.md)

- [Decision: API-owned onboarding](../../decisions/056-api-owned-member-onboarding.md)
- [Feature: Member onboarding](../../intent/feature-member-onboarding.md)
- [Pattern: API-owned onboarding](api-owned-onboarding.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
