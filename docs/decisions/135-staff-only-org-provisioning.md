# ADR-135: Camps are provisioned by platform staff only

**Status**: Accepted
**Date**: 2026-12-09

## Context

`apps/platform` let any authenticated account register a camp: `/orgs/new` rendered a wizard and
the `createOrg` server action inserted the `organizations` row, seeded abilities, a default
checklist and camp key, and made the caller `super_admin`. Marketing and dashboard CTAs ("Get
started", "Start free", "Create a camp") pointed at it. The owner now wants to provision every
camp personally.

An audit of every writer of `organizations` found one public-reachable path: `createOrg`
(`apps/platform/src/app/orgs/new/actions.ts`). No `services/api`, embed, MCP, edge-function or
auth-app route creates orgs. `organizations` has RLS enabled with no policies and no browser
grants (PLA-528), so a browser session cannot insert either. The remaining writers are seed and
test scripts (`scripts/seed-*.ts`, `scripts/mcp-pack-smoke.ts`, `e2e/scripts/seed-supabase-users.ts`)
and a legacy SQL migration, none reachable by users.

## Decision

1. **Authorization is existing `platform_staff` membership** (`isPlatformStaff` in `@playa-os/db`,
   `requirePlatformStaff` in `apps/platform/src/lib/platform-auth.ts`). No new table or role.
2. **`createOrg` rejects non-staff with `Forbidden`** before parsing input or touching the DB.
   Server actions are directly invokable, so this check is the real gate.
3. **`/orgs/new` has a layout calling `requirePlatformStaff()`**: non-staff get a 404 and the
   wizard never renders.
4. **The per-owner free-plan org cap in `createOrg` is removed.** Staff provision many camps, and
   non-staff cannot reach the action, so the cap no longer protects anything.
5. **Self-serve CTAs become "request a camp" `mailto:hello@playaos.app` links** on the marketing
   site (home, pricing, header, footer CTA), the public dashboard, and the platform console.
   Non-staff with zero orgs see "Camps are provisioned by PlayaOS" instead of an empty state with a
   create link. Staff still see the create links.
6. **Unchanged:** member sign-up into an existing camp (`apps/auth` `/c/[slug]/sign-up`),
   applications, invites and embed application submit. Personal-account sign-in for public tools
   (AI beta, packing, marketplace) also stays.

## Consequences

- New camps require staff action; there is no self-serve path to re-enable besides reverting this.
- New code that inserts into `organizations` from a user-reachable path must call `isPlatformStaff`
  first. Seed and CLI scripts are exempt.
- Staff are added to `platform_staff` out of band (SQL); this ADR adds no UI for it.

## Related

- [Feature: Multi-Tenancy](../../context/intent/feature-multi-tenancy.md)
- [Decision index entry](../../context/decisions/071-staff-only-org-provisioning.md)
