# 47. Camp-scoped, members-only marketplace

Date: 2026-07-02

## Status

Accepted

## Context

M5's paid unlock (PLA-873) is a per-camp, members-only marketplace at
`{slug}.playaos.app` — the relocated "private camp space." It sits alongside the
existing anonymous public gift-layer marketplace (M4), which uses the `listings`
table (`user_id → global_accounts`, world-readable RLS). We need camp listings
that are visible only to a camp's members and gated behind the `campScopedMarketplace`
plan feature (added in slice 1 / PLA-872).

Options for modeling camp listings:
1. A separate `camp_listings` table.
2. Extend `listings` with a `scope` discriminator + `org_id`.

## Decision

- **Extend `listings`** with `scope text not null default 'public'` and a nullable
  `org_id uuid references organizations(id)` — one table, one FTS index, one set of
  reply/image/flag relations. A `scope`/`org_id` check keeps the two shapes coherent
  (`public ⇒ org_id null`, `camp ⇒ org_id not null`).
- **Visibility is RLS, not app-only.** `listings_select_active` is narrowed to
  `status='active' AND scope='public'` so camp listings can never leak into the
  public browse. A new `listings_select_camp_member` policy exposes a camp listing
  only when `org_id = current_org_id()` — i.e. to a member whose active JWT org
  context is that camp. `insert`/`update` `WITH CHECK` is tightened so a member
  can't write a camp listing into a foreign org.
- **The paywall is app-layer, not RLS.** RLS doesn't know plans, so
  `createCampListing` / `listCampListings` (`packages/db/src/queries/camp-marketplace.ts`)
  call `checkPlanLimit(orgId, 'campScopedMarketplace')` first — the first real call
  site of the slice-1 gate. Both run under the member's RLS token
  (`buildRlsToken({ supabaseUserId, orgId })`).

## Consequences

- The public marketplace read path (`listPublicListings`, `getPublicListingById`,
  the image helpers) runs on `db`/`dbAdmin`, which **bypasses RLS** — so the
  `scope='public'` gate lives in the app query itself, not (only) in the narrowed
  `listings_select_active` policy. RLS is defense-in-depth for RLS-scoped callers;
  the dbAdmin browse must filter `scope='public'` explicitly or camp listings leak.
- A user in multiple camps sees only the active camp's listings — visibility follows
  the JWT `org_id` claim set by the portal, matching every other camp-scoped RLS
  policy (`current_org_id()`).
- No partial `(org_id, status)` index was added yet (the table is small post-M4 launch,
  and `CREATE INDEX CONCURRENTLY` can't run in the in-transaction migration). Add one
  when camp-marketplace volume warrants it.
- Next slices build the portal UI (`{slug}.playaos.app/marketplace`, members-only route)
  on top of these queries, and the claim→upgrade funnel (PLA-854/877).

## Update 2026-12-25

Plan-limit enforcement (`checkPlanLimit`, `PlanLimitAlert`) was removed for the AGPL-3.0
open-source release. The camp-scoped marketplace is no longer gated by a plan flag and is
available to every camp. The billing parts of ADR-046 are removed in a follow-up.
