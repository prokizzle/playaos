# Management Console — Implementation Design

**Date:** 2026-03-07
**Status:** Ready for implementation
**Builds on:** [2026-03-06-saas-platform-design.md](./2026-03-06-saas-platform-design.md)

---

## Summary

The management console is the platform dashboard at `playaos.app` (root domain). Camp portals live on subdomains (`{slug}.playaos.app`). The console is where org owners create camps, manage billing, configure settings, and access their portals.

This doc covers the concrete implementation: routes, components, data flow, and design system.

---

## Route Structure

```
src/app/
  (console)/                        # Root domain only
    layout.tsx                      # Sidebar + lightweight auth (userId, no org required)
    dashboard/page.tsx              # Camp cards, quick stats
    camps/
      page.tsx                      # List all camps
      new/page.tsx                  # Onboarding wizard (client component)
      [campId]/
        page.tsx                    # Single camp overview
        settings/page.tsx           # Name, slug, preset, feature toggles
    billing/page.tsx                # Plan details, usage meters, upgrade
    settings/page.tsx               # Account profile, notifications
    team/page.tsx                   # Platform-level collaborators
  (portal)/                         # Subdomains only (unchanged)
  (external)/                       # Root domain marketing (unchanged)
  (auth)/login/[[...rest]]/page.tsx # Shared login, fallbackRedirectUrl → /dashboard
```

---

## Auth Model

The console uses a lighter auth pattern than the portal:

```ts
// src/lib/auth/console.ts
export async function requireConsoleAuth() {
  const { userId } = await auth();
  if (!userId) redirect("/login");
  return { clerkUserId: userId };
}
```

No org required — user may have zero camps. Camp list queried via:

```ts
db.query.organizations.findMany({
  where: eq(organizations.ownerClerkUserId, clerkUserId),
});
```

---

## Console Layout

Sidebar navigation with collapsible state. DaisyUI + Tailwind.

**Sidebar sections:**
- Dashboard
- Camps
- Billing
- Settings
- Team
- Help & Docs (external link)

**Design tokens (from ui-ux-pro-max):**

| Role | Value |
|------|-------|
| Font (headings) | Inter (already in project) |
| Font (body) | Inter |
| Style | Data-Dense Dashboard — clean, space-efficient, KPI cards |
| Icons | Lucide (already in project) |
| Theme | DaisyUI default (matches existing portal) |

Follows existing project conventions: DaisyUI components, `cn()` for conditional classes, Tailwind utilities, no inline styles.

**Accessibility:**
- Skip-to-content link
- Keyboard-navigable sidebar (tab order matches visual order)
- Focus rings on all interactive elements
- `cursor-pointer` on all clickable elements
- `prefers-reduced-motion` respected for transitions
- Minimum 4.5:1 text contrast ratio

---

## Dashboard Page

Shows all camps owned by the user as cards.

Each camp card displays:
- Camp name + slug badge (`{slug}.playaos.app`)
- Plan badge (free/pro/scale)
- Member count
- Status indicator (active / setup needed)
- "Open Portal" button → `{slug}.playaos.app` in new tab
- "Settings" link → `/camps/[campId]/settings`

Empty state: full-width CTA → "Create your first camp" → `/camps/new`

Zero camps: auto-redirect to `/camps/new` (onboarding).

---

## Onboarding Wizard (`/camps/new`)

Client component. Four steps. State held in React state — no DB writes until final submit.

### Step 1: Name & Subdomain
- Camp name text input
- Slug auto-generated from name (kebab-case), editable
- Live availability check via server action (debounced)
- Preview: `{slug}.playaos.app`

### Step 2: Choose a Preset
Visual cards with icon, name, description, and feature chips.

Presets defined in `src/config/presets.ts`:

| Preset | Key | Features |
|--------|-----|----------|
| Burning Man Camp | `burning_man_camp` | Full: membership, applications, dues, shifts, shelters, inventory, kitchen, caravans, SAP, documents, bikes |
| Regional Burn Camp | `regional_camp` | Like BM camp minus SAP, caravans |
| Art Car / Mutant Vehicle | `art_car` | Membership, shifts, build tasks, donations, vehicle registration |
| Festival Camp | `festival_camp` | Membership, dues, shifts, inventory |
| Membership Only | `membership` | Members, dues, communication |
| Operations | `operations` | Shifts, tasks, inventory, budget (no membership/applications) |
| Lite | `lite` | Membership, dues, basic communication |

Each preset maps to a `features` JSONB object and a set of `org_abilities` seed rows.

### Step 3: Choose a Plan
Cards with plan comparison:

| | Free | Pro | Scale |
|---|---|---|---|
| Members | 25 | 150 | Unlimited |
| Admins | 1 | 5 | Unlimited |
| Camps | 1 | 3 | 10 |
| Custom domain | — | Yes | Yes |
| Broadcasts | 100/mo | 1,000/mo | Unlimited |

No payment collection in this phase — plan stored on org, billing integration later.

### Step 4: Invite Team (Optional)
- Email inputs to invite co-admins
- "Skip for now" button
- Uses Clerk org invitation flow

### On Submit (Server Action)
1. Create Clerk Organization via Backend API
2. Insert `organizations` row with preset, features, plan, owner
3. Seed `org_abilities` rows from preset template
4. Seed `org_content` defaults
5. Add owner as member of Clerk org (`org:super_admin` role)
6. Redirect to `/camps/[campId]`

---

## Billing Page

- Current plan card with usage meters (members used / limit)
- Plan comparison table
- Upgrade/downgrade buttons (placeholder — no Stripe yet)
- Payment history (empty state)

Plan enforcement via `src/lib/plans/check-limits.ts`:

```ts
export async function checkPlanLimits(orgId: string): Promise<PlanLimits> {
  const org = await getOrg(orgId);
  const plan = PLAN_DEFINITIONS[org.plan];
  const memberCount = await getMemberCount(orgId);
  return {
    canAddMember: memberCount < plan.maxMembers,
    canAddAdmin: adminCount < plan.maxAdmins,
    // etc.
  };
}
```

Soft enforcement initially — warn at boundaries, don't hard-block.

---

## Camp Settings (`/camps/[campId]/settings`)

- Edit name, slug (with availability check)
- Change preset (re-seeds features, with confirmation)
- Individual feature toggles (override preset defaults)
- Custom domain setup (CNAME instructions + verification polling)
- Danger zone: delete camp, transfer ownership

---

## Config Files

### `src/config/presets.ts`
Preset definitions: name, description, icon, default features, default abilities.

### `src/config/plans.ts`
Plan tier definitions: name, limits (members, admins, camps, broadcasts), feature gates (custom domain, etc.).

---

## New Files

| File | Purpose |
|------|---------|
| `src/app/(console)/layout.tsx` | Sidebar nav + `requireConsoleAuth()` |
| `src/app/(console)/dashboard/page.tsx` | Camp cards overview |
| `src/app/(console)/camps/page.tsx` | Camp list |
| `src/app/(console)/camps/new/page.tsx` | Onboarding wizard |
| `src/app/(console)/camps/[campId]/page.tsx` | Camp detail |
| `src/app/(console)/camps/[campId]/settings/page.tsx` | Camp settings |
| `src/app/(console)/billing/page.tsx` | Plan + usage |
| `src/app/(console)/settings/page.tsx` | Account settings |
| `src/app/(console)/team/page.tsx` | Collaborators |
| `src/lib/auth/console.ts` | `requireConsoleAuth()` — userId only |
| `src/config/presets.ts` | Preset definitions |
| `src/config/plans.ts` | Plan tier definitions |
| `src/lib/plans/check-limits.ts` | Plan enforcement |

## Modified Files

| File | Change |
|------|--------|
| `src/app/(auth)/login/[[...rest]]/page.tsx` | `fallbackRedirectUrl` → `/dashboard` |
| `docs/glossary.md` | Add: console, preset, plan tier |

---

## Implementation Phases

### Phase 1: Console Shell
- `(console)/layout.tsx` with sidebar
- `requireConsoleAuth()`
- Dashboard page (camp cards, empty state)
- Login redirect to `/dashboard`

### Phase 2: Onboarding Wizard
- `/camps/new` wizard (4 steps)
- `src/config/presets.ts` + `src/config/plans.ts`
- Camp creation server action (Clerk org + DB + seeding)

### Phase 3: Camp Detail & Settings
- `/camps/[campId]` overview
- `/camps/[campId]/settings` with feature toggles
- Slug availability API

### Phase 4: Billing & Plan Enforcement
- Billing page with usage meters
- `checkPlanLimits()` utility
- Soft enforcement at creation boundaries

### Phase 5: Team Management
- Platform-level collaborator invites
- Role management (owner, collaborator)

---

## Design References

- **UI/UX:** Use `/ui-ux-pro-max` skill for component design decisions
- **Style:** Data-Dense Dashboard — clean grid layouts, KPI cards, minimal padding
- **Components:** DaisyUI + Tailwind (match existing portal conventions)
- **Icons:** Lucide React (already in project)
- **Accessibility:** WCAG AA minimum, keyboard nav, skip links, focus rings
- **Responsive:** 375px, 768px, 1024px, 1440px breakpoints
