# PLA-238 — Per-Org Feature Toggles for WAFW-removed Surfaces

**Date:** 2026-05-02
**Status:** Draft (needs approval)
**Linear:** [PLA-238](https://linear.app/feelingmindful/issue/PLA-238/drop-unused-db-tables-fix-all-references)

## Re-scope from original

The original Linear ticket was a parity port of WAFW-254 ("Drop unused DB tables + fix all references"). PlayaOS does **not** want parity here: WaffleCamp Web (WAFW) is a deliberately minimal portal subset, and PlayaOS's product positioning is the full-featured platform. Camps choosing PlayaOS specifically value the broader feature set; stripping it would defeat the positioning.

The actual port-worthy work is making the WAFW-removed admin surfaces **opt-in per org** rather than globally on. Tables, pages, server actions, and nav entries all stay; orgs decide what's exposed.

## Goals

1. Every WAFW-254-removed admin surface is gated by a per-org feature flag.
2. Existing orgs see no behavior change (default-allow when `features` is empty or missing the flag).
3. Org owners can toggle features in admin settings without re-running `createOrg()`.
4. Nav entries, page routes, and server actions all respect the same flag (single source of truth).

## Non-goals

- Drop tables, drop nav entries, drop pages, drop server actions, drop CASL subjects. (See `project_full_featured_vs_wafw.md` memory.)
- Replace the existing CASL ability system. This spec **extends** it, doesn't redesign it.
- Rate-limit or plan-tier feature gating. That's a separate concern (`PLANS[plan].*` already gates capacity; this gates *surface area*).
- Member-portal feature gating. WAFW-254 was admin-side only; member-portal toggles can be a follow-up if needed.

## Existing infrastructure

PlayaOS already has the toggle plumbing — it's just under-used:

| Component | Where | Current state |
|---|---|---|
| `organizations.features` jsonb column | `src/lib/drizzle/schema/schema.ts:2678` | Exists. Defaults to `{}`. Populated at org creation by `buildPresetFeatures()`. |
| `OrgFeature` type union | `src/lib/casl/abilities.ts` | 17 features after Phase 1 (was 11; PLA-238 added Inventory/Tasks/Vendor/Checkin/AdminTeams/BikeRentals). `ORG_FEATURES` const tuple is the single source of truth for iteration; type↔tuple drift caught at compile time. |
| `buildPresetFeatures(preset)` | `src/lib/casl/presets.ts` | Sets defaults per preset (`theme_camp`, `art_car`, `lite`, etc.) at org creation. Updated in Phase 1 to set explicit defaults for every new flag. |
| `isFeatureEnabled(features, flag)` | `src/lib/casl/features.ts` | New in Phase 1. Default-allow on null/undefined/{}/missing-key/null-value. |
| `requireFeatureFromOrg(features, flag)` | `src/lib/casl/features.ts` | New in Phase 1. Throws `ForbiddenError` when explicitly disabled. |
| Nav `requiredFeature?: OrgFeature` prop | `src/components/admin-nav.tsx:51` | Already gates Applications, Budget, Shelters, Kitchen, BikeFleet (5 surfaces). Phase 2 extends to the new flags. |
| `org-context.ts` features loader | `src/lib/org-context.ts:75,96` | Surfaces `features` to the request context as `Record<string, unknown>`. |

**What's missing (after Phase 1):**
- Page-level guards on the WAFW-254 routes (Phase 3).
- Server-action `requireFeatureFromOrg()` calls on the WAFW-254 mutating actions (Phase 3).
- Nav entries for the new flags (Phase 2 — already-gated entries are fine; Inventory/Tasks/Vendors/Checkin/AdminTeams need tagging).
- A per-org admin settings UI to flip flags after creation (Phase 4).

## Feature catalog

Mapping each WAFW-254 nav-removed surface to a flag. **Already-dropped** surfaces (per the 2026-03-21 schema-cleanup spec — camp_games, summer_camp, rideshare, caravans, chat_groups) are not in scope.

| Feature flag (proposed) | Existing? | Tables | Admin routes | Default for new orgs |
|---|---|---|---|---|
| `BudgetManagement` | yes | `budgetItems`, vendor budget summary views | `/admin/budget` | preset-driven (already wired) |
| `KitchenManagement` | yes | `kitchenDailyNotes`, `menuItems`, `menuIngredients`, kitchen views | `/admin/kitchen/*` | preset-driven (already wired) |
| `InventoryManagement` | **NEW** | `inventoryItems`, `inventoryLocations`, `inventoryAuditLogs`, `inventoryTransactions`, `inventoryShoppingList` view | `/admin/inventory`, `/admin/inventory/smart-list` | ON for `theme_camp` / `regional_camp` / `operations`; OFF for `lite` / `membership` |
| `TasksManagement` | **NEW** | `tasks` | `/admin/tasks` | ON for `theme_camp` / `regional_camp` / `operations`; OFF for `lite` / `membership` |
| `VendorManagement` | **NEW** | `vendors` (referenced from budget) | `/admin/vendors`, `/admin/vendors/[id]` | ON when `BudgetManagement` is on; OFF otherwise (vendors only meaningful with budgets) |
| `CampCheckin` | **NEW** | `checkinLog` | `/admin/checkin` | ON for `theme_camp` / `regional_camp`; OFF for `lite` / `membership` / `art_car` |
| `AdminTeams` | **NEW** | `adminTeams`, `adminTeamMembers` | `/admin/settings/teams` | ON for `theme_camp` / `regional_camp` / `operations`; OFF for `lite` |
| `BikeRentals` | **NEW** *(if we want it gated)* | `bikeInventory`, `bikeTypes`, `bikeRentals` | `/admin/bikes` | OFF by default — niche feature |

Open questions for review:
1. `KitchenManagement.shopping` — is `/admin/kitchen/procurement` covered by `KitchenManagement`, or does it need its own `KitchenProcurement` flag? (Cleaner if it stays under `KitchenManagement`; gate per sub-page only if camps complain.)
2. `BikeRentals` — was this in WAFW's removed list? Confirm before adding.
3. `Documents` — `/admin/documents/*` — pre-existing across PlayaOS, not flagged as WAFW-removed in the project memory. Likely *not* in scope unless we want to standardize the gating across all surfaces.

## Architecture

### Read path (Phase 1, shipped)

```ts
// src/lib/casl/features.ts
export function isFeatureEnabled(
  features: Record<string, unknown> | null | undefined,
  flag: OrgFeature,
): boolean {
  // Default-allow when the flag is absent OR when the value is null /
  // undefined — preserves behavior for orgs predating this flag, and
  // ensures the Phase 4 admin UI can write `null` to mean "reset to
  // default" without silently disabling the feature.
  if (!features) return true;
  if (!(flag in features)) return true;
  const value = features[flag];
  if (value === null || value === undefined) return true;
  return Boolean(value);
}
```

The CASL `Ability` already provides `ability.can("access", "BudgetManagement")` — but that path is preset-derived at *creation time* and frozen. To support *runtime* toggle changes (admin flips a switch in settings), we read directly from `organizations.features` instead of from the cached ability. The `isFeatureEnabled()` helper is the canonical check.

The CASL ability stays as the **default scaffolding** at org creation: `buildPresetFeatures()` writes the preset's defaults into `features` on `createOrg()`. After that, the admin UI flips entries directly in the `features` jsonb.

### Server-side guard (Phase 1, shipped)

```ts
// src/lib/casl/features.ts
export function requireFeatureFromOrg(
  features: Record<string, unknown> | null | undefined,
  flag: OrgFeature,
): void {
  if (!isFeatureEnabled(features, flag)) {
    throw new ForbiddenError(`Feature "${flag}" is disabled for this org`);
  }
}
```

Note: the helper takes a `features` map directly rather than calling `requireOrgContext()` itself. Server actions already pull `requireOrgContext()` on the auth path, so passing the resulting `features` through is a no-op call. Avoiding a second `requireOrgContext()` lookup keeps the gate cheap to wear in actions that already have the context in scope.

Drop into every page server-action and route handler that touches a flagged surface (Phase 3). Pages additionally use `redirect("/admin")` on disabled features rather than throwing, since a page render is a navigation, not a mutation.

### Nav guard

`admin-nav.tsx` already accepts `requiredFeature?: OrgFeature` per nav entry. Audit and tag every WAFW-254-removed entry. Nav rendering reads `org.features` and filters out disabled entries.

### Admin UI

Add a new admin settings page `/admin/settings/features` (super_admin only):
- Lists each `OrgFeature` with current state.
- Description for each (one-liner).
- Toggle saves to `organizations.features` jsonb.
- Disabling a feature does NOT delete data — just hides the surface. Re-enabling restores immediately.
- Surface a "Reset to preset defaults" action that re-runs `buildPresetFeatures(preset)`.

### Migration

No schema migration. The column exists. No data migration: existing orgs keep their current `features` jsonb (most are `{}` or have only preset-set keys; new flags will be absent and `isFeatureEnabled()` defaults to true).

A **one-time backfill is optional**: write the full preset-default feature map into every org's `features` jsonb so the admin UI can show the current "true/false" state for every flag explicitly. Trade-off: backfill makes the UI cleaner (no "null = allowed" inference) but is a destructive write across all orgs. Recommended: skip the backfill and have the UI render "not set (allowed)" for absent keys.

## Implementation phases

**Phase 1 — Type-system extension (PR #160, shipped)**
- Extended `OrgFeature` union with the 6 new flags. ✓
- Added `ORG_FEATURES` const tuple + compile-time exhaustiveness check (`_ExhaustiveOrgFeatures`) so type↔tuple drift fails to compile. ✓
- Updated `buildPresetFeatures()` to set explicit `can`/`cannot` for every new flag in every preset. ✓
- Added `isFeatureEnabled()` + `requireFeatureFromOrg()` in `src/lib/casl/features.ts`. ✓
- Tests: 60/60 pass — `casl/presets.test.ts` (per-preset matrix), `casl/features.test.ts` (default-allow semantics + null-value handling + tuple/union parity). ✓

**Phase 2 — Nav guards (1 PR, small)**
- Tag every WAFW-254 nav entry with `requiredFeature`.
- Verify nav filtering still renders the same set for every existing preset.
- No new pages or server-action changes.

**Phase 3 — Page + server-action guards (1 PR per feature, or one bundled if quick)**
- For each flag: add `requireFeature(flag)` to the page server actions in that surface.
- Add `redirect("/admin")` on the page's render when disabled.
- Tests: page-level integration test that disabling the flag returns a redirect.

**Phase 4 — Admin settings UI (1 PR, medium)**
- New route `/admin/settings/features`.
- Server action to update `organizations.features`.
- "Reset to preset" action.

**Phase 5 — Audit + cleanup (1 PR, small)**
- Confirm every WAFW-254 surface is gated.
- Update `docs/glossary.md` with the toggle vocabulary.
- Update CASL preset matrix doc (if one exists).

Each phase is independently shippable. Phase 1 + 2 can land as a single PR if small enough.

## Backward compatibility

The critical invariant: **empty or missing `features` flag = ALLOWED, not denied.**

This protects:
- Orgs created before the preset system existed (legacy bare `{}`).
- Orgs created with a preset that didn't know about a new flag (e.g. theme_camp orgs that pre-date the `Inventory` flag — they should keep seeing inventory).
- Orgs whose admins haven't visited the new toggle UI.

Net effect: shipping Phase 1 alone is a no-op. Phase 2 only changes nav rendering for orgs that have a flag explicitly set to `false`. No silent feature loss.

## Acceptance criteria

- [x] `OrgFeature` union includes flags for every admin surface listed in the catalog above. *(Phase 1)*
- [x] `buildPresetFeatures()` sets sensible defaults per preset for every new flag. *(Phase 1)*
- [x] `isFeatureEnabled()` returns `true` when the flag is absent or `features` is null/empty/null-valued. *(Phase 1)*
- [x] `requireFeatureFromOrg()` throws `ForbiddenError` when the flag is `false`. *(Phase 1)*
- [ ] Every WAFW-254-removed admin route has both a page-level redirect AND a server-action `requireFeatureFromOrg` guard. *(Phase 3)*
- [ ] Admin nav filters out entries for disabled features. *(Phase 2)*
- [ ] `/admin/settings/features` lists all flags with current state and lets super_admins toggle them. *(Phase 4)*
- [ ] Disabling a feature retains its data — re-enabling restores immediately. *(Phase 4)*
- [ ] Tests cover: empty `features` → all enabled; explicit `false` → guarded; UI toggle round-trips through DB. *(Phase 1 partial; Phase 4 completes)*
- [x] No existing test regressions; no migration required. *(Phase 1)*

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Default-allow lets an org accidentally expose a feature their preset opted out of | Medium | Audit `buildPresetFeatures()` for `cannot("access", X)` calls — those mean the preset *intentionally* denies. Treat absent-key as preset-default, not blanket-allow, on those surfaces. (Cleanest: backfill preset defaults at first read.) |
| Stale CASL ability cached in session won't reflect runtime toggle changes | Medium | Read `features` directly from request context (`requireOrgContext`) every request. Don't rely on serialized ability. |
| Non-admin server action paths get missed in the audit | Medium | Phase 5 is a sweep — grep every reference to a flagged table and confirm a guard is on the path. |
| Future preset adds a flag that's not in the union | Low | TS won't compile. Contract is sound. |
| Inconsistent guards (nav hidden but server action allowed) | Medium | Convention: every flag gates **all three layers** (nav, page, action). Phase 5 audit verifies. |

## Out of scope (file as separate Linear issues if needed)

- Member-portal toggles (member-facing pages by feature flag).
- Plan-tier-derived flags (e.g. `BikeRentals` only on `network` plan).
- Toggle audit log (who flipped what when).
- Per-role feature visibility (admin sees `Vendors`, super_admin sees `AdminTeams`).
- Bulk toggle operations across orgs (platform-admin tool).
