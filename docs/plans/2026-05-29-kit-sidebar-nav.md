# Reusable role-aware SidebarNav in the kit Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (or executing-plans) to implement task-by-task. Steps use TDD (failing test → run → implement → pass → commit).

**Goal:** Add one reusable, framework-agnostic, access-agnostic `SidebarNav` primitive to the `@playaos` kit — styled like the waffles-admin portal `AdminNav` (sections, accordion, prefix-active, role filtering) — and adopt it across the platform console and the portal (member + a new role-aware admin nav).

**Architecture:** Split STRUCTURE (kit) from POLICY (app), per the kit's headless-escape-hatch philosophy. The kit `SidebarNav` owns rendering + structural behavior (titled accordion sections with exclusive-radio collapse + auto-expand of the active section, flat top-level groups, prefix-match active state with an `exact` opt-out, `separated` border-t groups, empty-section removal, ported waffles DaisyUI styling). It injects POLICY via a `canAccess?(item)` callback (CASL `ability.can` for playa-os) with a built-in `userRoles[] + isSuperuser` string-intersection fallback that reproduces waffles' `canSeeItem`. It stays framework-agnostic: `currentPath` prop (no internal `usePathname`), injectable `linkComponent` (default `"a"`; apps inject `next/link`), and an `onNavigate` callback (closes the mobile drawer). Lives in `@playaos/ui` next to `AdminShellLayout`, re-exported through `@playaos/ui-default` → `@playaos/ui-kit` (the same chain `AdminShellLayout`/`NavItem` use). Rendered via `AdminShellLayout`'s existing `navSlot`.

**Tech Stack:** React + TypeScript, DaisyUI classes, lucide-react (icons, peer — consumer passes icon components), Vitest + @testing-library/react (jsdom), Biome. Reference: the waffles-admin repo's `src/components/admin-nav.tsx` + `src/lib/admin-nav-data.ts`.

**Supersedes:** PLA-667 (platform contextual nav — already merged, refactored here), PLA-668 (org-name header → `header` slot), PLA-669 (mobile drawer close → `onNavigate`).

---

## Pre-flight (read before starting)
- **Reference (the desired look/behavior):** the waffles-admin repo's `src/components/admin-nav.tsx` (accordion + `canSeeItem` + `sectionContainsPath` + styling) and `src/lib/admin-nav-data.ts` (`NavItem{href,label,icon,requiredRoles?}`, `NavSection{title?,items}`, `settingsItems`). Port the classes verbatim.
- **Export chain:** `AdminShellLayout` + `NavItem` are defined in `packages/ui/src/AdminShellLayout.tsx`, exported from `packages/ui/src/index.ts`, and re-exported by `packages/ui-default/src/index.ts` and `packages/ui-kit/src/index.ts` (consumers import from `@playaos/ui-kit`). Mirror this exact chain for `SidebarNav`. CONFIRM the chain by reading the three barrels before editing.
- **Namespace:** `@playaos/ui` / `@playaos/ui-default` / `@playaos/ui-kit` (NO hyphen).
- **Kit build:** after editing kit source, `pnpm --filter @playaos/ui --filter @playaos/ui-default --filter @playaos/ui-kit build` so tsc/consumers see new exports.
- **`"use client"`:** `SidebarNav.tsx` IS interactive (onClick, accordion radio) → mark it `"use client"`. The directive is per-file; `AdminShellLayout.tsx` (no directive) is unaffected by the shared barrel.
- **CI parity:** CI runs root `pnpm test` (root vitest) AND `tsc --noEmit` (which typechecks test files — the Next build's tsc does NOT). Run BOTH locally for platform/portal changes. Root vitest needs `@/lib/*` aliases in `vitest.config.ts` for app files imported by root-run tests (add if a new one is introduced).

---

## Task 1: `SidebarNav` primitive in `@playaos/ui` + barrel exports

**Files:**
- Create: `packages/ui/src/SidebarNav.tsx`
- Create: `packages/ui/src/SidebarNav.test.tsx`
- Modify: `packages/ui/src/index.ts`, `packages/ui-default/src/index.ts`, `packages/ui-kit/src/index.ts` (add the export to each barrel, mirroring `AdminShellLayout`)

**Step 1: Write the failing test** — `packages/ui/src/SidebarNav.test.tsx`:
```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SidebarNav, type SidebarNavSection } from "./SidebarNav";

const sections: SidebarNavSection[] = [
  { items: [{ href: "/", label: "Dashboard", exact: true }] },
  {
    title: "Finance",
    items: [
      { href: "/payments", label: "Payments", requiredRoles: ["finance"] },
      { href: "/dues", label: "Dues", requiredRoles: ["finance"] },
    ],
  },
  { title: "Camp", items: [{ href: "/shifts", label: "Shifts" }] },
];

describe("SidebarNav", () => {
  it("renders all items when no access policy is given", () => {
    render(<SidebarNav sections={sections} currentPath="/" />);
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Payments" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Shifts" })).toBeInTheDocument();
  });

  it("hides role-gated items and drops the now-empty section (userRoles fallback)", () => {
    render(<SidebarNav sections={sections} currentPath="/" userRoles={[]} />);
    expect(screen.queryByRole("link", { name: "Payments" })).not.toBeInTheDocument();
    expect(screen.queryByText("Finance")).not.toBeInTheDocument(); // empty section removed
    expect(screen.getByRole("link", { name: "Shifts" })).toBeInTheDocument(); // ungated stays
  });

  it("shows role-gated items when the user has the role", () => {
    render(<SidebarNav sections={sections} currentPath="/" userRoles={["finance"]} />);
    expect(screen.getByRole("link", { name: "Payments" })).toBeInTheDocument();
  });

  it("superuser sees everything regardless of roles", () => {
    render(<SidebarNav sections={sections} currentPath="/" userRoles={[]} isSuperuser />);
    expect(screen.getByRole("link", { name: "Payments" })).toBeInTheDocument();
  });

  it("uses a canAccess callback when provided (overrides userRoles)", () => {
    const canAccess = vi.fn((item) => item.label !== "Dues");
    render(<SidebarNav sections={sections} currentPath="/" canAccess={canAccess} />);
    expect(screen.getByRole("link", { name: "Payments" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Dues" })).not.toBeInTheDocument();
  });

  it("marks the active item by prefix; exact opts out on sub-paths", () => {
    render(<SidebarNav sections={sections} currentPath="/payments/123" userRoles={["finance"]} />);
    expect(screen.getByRole("link", { name: "Payments" })).toHaveClass("bg-primary");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveClass("bg-primary");
  });

  it("fires onNavigate when an internal link is clicked", () => {
    const onNavigate = vi.fn();
    render(<SidebarNav sections={sections} currentPath="/" onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole("link", { name: "Shifts" }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it("renders a custom linkComponent", () => {
    const Custom = (props: Record<string, unknown>) => <a data-custom="yes" {...props} />;
    render(<SidebarNav sections={[{ items: [{ href: "/x", label: "X" }] }]} currentPath="/" linkComponent={Custom} />);
    expect(screen.getByRole("link", { name: "X" })).toHaveAttribute("data-custom", "yes");
  });
});
```

**Step 2: Run, verify FAIL** — `pnpm --filter @playaos/ui exec vitest run src/SidebarNav.test.tsx` → FAIL (module missing). (If `@playaos/ui` has no vitest config/jsdom setup, mirror `packages/ui-kit`'s — it was given one in PLA-665; copy `vitest.config.ts` + `src/test/setup.ts` + the test devDeps. Verify first; resolve before Step 3 so the failure is "module not found", not "environment".)

**Step 3: Implement** — `packages/ui/src/SidebarNav.tsx`:
```tsx
"use client";

import type { ComponentType, ElementType, ReactNode } from "react";

export interface SidebarNavItem {
  href: string;
  label: string;
  icon?: ComponentType<{ className?: string }>;
  /** Generic role gate for the built-in userRoles fallback. Ignored when canAccess is provided. */
  requiredRoles?: string[];
  /** Active only on an exact path match (e.g. a dashboard root). Default: prefix match. */
  exact?: boolean;
  external?: boolean;
}

export interface SidebarNavSection {
  /** Omit for a flat, un-titled top-level group (no accordion). */
  title?: string;
  titleIcon?: ComponentType<{ className?: string }>;
  items: SidebarNavItem[];
  /** Render a top border above this section (e.g. a Settings group). */
  separated?: boolean;
}

export interface SidebarNavProps {
  sections: SidebarNavSection[];
  /** Current route path (consumer passes e.g. usePathname()). */
  currentPath: string;
  /** Per-item visibility policy. When provided, overrides userRoles/isSuperuser. */
  canAccess?: (item: SidebarNavItem) => boolean;
  /** Built-in fallback policy: an item with requiredRoles is shown if the user has one. */
  userRoles?: string[];
  isSuperuser?: boolean;
  /** Link element (default "a"). Apps inject next/link. */
  linkComponent?: ElementType;
  /** Fired on internal-link click (e.g. close the mobile drawer). */
  onNavigate?: () => void;
  /** Titled sections collapse into a DaisyUI accordion (default true). */
  accordion?: boolean;
  /** Rendered above the sections (e.g. a back link or org-name header). */
  header?: ReactNode;
}

const ITEM_CLASS = "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors";
const ACTIVE = "bg-primary text-primary-content";
const INACTIVE = "text-base-content/60 hover:bg-base-200 hover:text-base-content";

function isItemActive(item: SidebarNavItem, currentPath: string): boolean {
  if (item.external) return false;
  return item.exact ? currentPath === item.href : currentPath === item.href || currentPath.startsWith(`${item.href}/`);
}

export function SidebarNav({
  sections,
  currentPath,
  canAccess,
  userRoles,
  isSuperuser = false,
  linkComponent,
  onNavigate,
  accordion = true,
  header,
}: SidebarNavProps) {
  const LinkEl = (linkComponent ?? "a") as ElementType;

  const allow =
    canAccess ??
    ((item: SidebarNavItem) => {
      if (isSuperuser) return true;
      if (!item.requiredRoles || item.requiredRoles.length === 0) return true;
      return item.requiredRoles.some((r) => (userRoles ?? []).includes(r));
    });

  const visible = sections
    .map((s) => ({ ...s, items: s.items.filter(allow) }))
    .filter((s) => s.items.length > 0);

  const activeTitle = visible.find((s) => s.title && s.items.some((i) => isItemActive(i, currentPath)))?.title;
  const radioName = "sidebar-nav-accordion";

  function renderItem(item: SidebarNavItem) {
    const active = isItemActive(item, currentPath);
    const Icon = item.icon;
    const className = `${ITEM_CLASS} ${active ? ACTIVE : INACTIVE}`;
    const linkProps = item.external
      ? { href: item.href, target: "_blank", rel: "noopener noreferrer", className }
      : { href: item.href, onClick: onNavigate, className };
    return (
      <LinkEl key={item.href} {...linkProps}>
        {Icon ? <Icon className="h-4 w-4" /> : null}
        {item.label}
      </LinkEl>
    );
  }

  return (
    // key on the active section re-inits the accordion's defaultChecked on route change
    <nav key={activeTitle ?? "none"} className="flex flex-col" aria-label="Sidebar">
      {header}
      {visible.map((section, idx) => {
        if (!section.title) {
          return (
            <div key={`top-${idx}`} className="flex flex-col gap-0.5">
              {section.items.map(renderItem)}
            </div>
          );
        }
        const TitleIcon = section.titleIcon;
        const titleClass =
          "collapse-title min-h-0 px-3 py-2 font-semibold text-base-content/50 text-sm uppercase tracking-wider";
        if (!accordion) {
          return (
            <div key={section.title} className={`mt-2${section.separated ? " border-t pt-2" : ""}`}>
              <div className={titleClass}>
                {TitleIcon ? <TitleIcon className="mr-2 inline h-4 w-4" /> : null}
                {section.title}
              </div>
              <div className="flex flex-col gap-0.5">{section.items.map(renderItem)}</div>
            </div>
          );
        }
        const open = activeTitle === section.title;
        return (
          <div key={section.title} className={`collapse-arrow collapse mt-2 rounded-none${section.separated ? " border-t" : ""}`}>
            <input type="radio" name={radioName} defaultChecked={open} className="min-h-0" aria-label={section.title} />
            <div className={titleClass}>
              {TitleIcon ? <TitleIcon className="mr-2 inline h-4 w-4" /> : null}
              {section.title}
            </div>
            <div className="collapse-content px-0">
              <div className="flex flex-col gap-0.5">{section.items.map(renderItem)}</div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}
```

**Step 4: Run, verify PASS** — `pnpm --filter @playaos/ui exec vitest run src/SidebarNav.test.tsx`.

**Step 5: Export from the barrels** — add `SidebarNav` + its types to `packages/ui/src/index.ts`, then re-export from `packages/ui-default/src/index.ts` and `packages/ui-kit/src/index.ts` exactly as `AdminShellLayout`/`NavItem` are exported (read those barrels first; match the `export { ... } from`/`export type { ... }` style). Build: `pnpm --filter @playaos/ui --filter @playaos/ui-default --filter @playaos/ui-kit build` → succeeds; confirm `SidebarNav` in `packages/ui-kit/dist/index.d.ts`.

**Step 6: Commit** — `git add packages/ui/src/SidebarNav.tsx packages/ui/src/SidebarNav.test.tsx packages/ui/src/index.ts packages/ui-default/src/index.ts packages/ui-kit/src/index.ts` (+ any vitest config copied) → `git commit -m "feat(ui-kit): reusable role-aware SidebarNav primitive"`.

---

## Task 2: Refactor platform `PlatformNav` onto `SidebarNav`

**Files:** Modify `apps/platform/src/components/platform-nav.tsx` (+ `platform-nav.test.tsx`).

The current `PlatformNav` (PLA-667) hand-rolls the contextual global↔org swap, active state, and a `closeMobileDrawer` DOM hack. Refactor it to build `SidebarNavSection[]` and render `<SidebarNav>`:
- Keep the `activeOrgId(pathname)` logic. Outside an org → global sections; inside → org sections (Dashboard exact, Admins, Settings, Integrations, Developer, Audit) with `header` = the "← All organizations" back `Link`.
- Pass `currentPath={usePathname()}`, `linkComponent={Link}` (next/link), and `onNavigate={closeMobileDrawer}` (move the existing `input.drawer-toggle` uncheck into the onNavigate handler — same mechanism, now via the primitive's hook).
- No role gating on the platform nav (omit `canAccess`/`userRoles`).
- Preserve the existing test assertions (global vs org swap, hrefs, back link, exact dashboard, active item, drawer-close). Update them to the new structure as needed; all must pass under ROOT vitest.

Build: `pnpm --filter @playa-os/platform run build` + root vitest on the test. Commit: `refactor(platform): build PlatformNav on the kit SidebarNav`.

---

## Task 3: Refactor portal `MemberNav` onto `SidebarNav`

**Files:** Modify `apps/portal/src/components/member-nav.tsx` (+ its test).

Map the existing `navSections` to `SidebarNavSection[]` (the shapes are nearly identical). Render `<SidebarNav sections={...} currentPath={usePathname()} linkComponent={Link} onNavigate={...}/>`. Preserve current behavior: no role gating; keep the `NEXT_PUBLIC_MARKETPLACE_URL` env-flag conditional item (build the sections array with it conditionally included); keep the separated Settings group (`separated: true`). The member nav previously used **exact** active match — switch to the primitive's default prefix match (better for sub-routes) UNLESS a test asserts exact; reconcile. Update the test; run under the portal filter + root vitest. Verify where `MemberNav` is mounted (find the member layout) still compiles. Build portal. Commit: `refactor(portal): build MemberNav on the kit SidebarNav`.

---

## Task 4: New role-aware portal `AdminNav` (the headline feature)

**Files:**
- Create: `apps/portal/src/components/admin-nav-data.ts` (sections + items, with `requiredRoles`/CASL metadata)
- Create: `apps/portal/src/components/admin-nav.tsx` (`"use client"` wrapper rendering `SidebarNav`)
- Create: tests for both
- Modify: `apps/portal/src/app/admin/layout.tsx` (replace flat `NAV_ITEMS` with `navSlot={<AdminNav .../>}`; resolve the user's role/ability server-side and pass it down)

**INVESTIGATE FIRST (the role/access source is the key unknown — report findings before coding):**
1. How does the portal expose the current user's role/ability to a **client** component? Check `@playa-os/casl` (is there a client ability provider/context? a way to pack `ability.rules` server→client?) and `profile.role` (single enum). Find the canonical "can this user see X" check used elsewhere in the portal admin UI (FeatureGate? `ability.can`? role compare?).
2. Read `apps/portal/src/app/admin/layout.tsx` — it currently renders `AdminShellLayout navItems={NAV_ITEMS}` with TODOs for role-based nav. Determine how to get the user's role/ability in this layout (server: `requireOrgContext()` / `requirePortalAuth()` returns `role` + `ability`).

**Approach (adapt to what you find):**
- `admin-nav-data.ts`: define `SidebarNavSection[]` for the portal admin area. Only include routes that actually exist under `apps/portal/src/app/admin/*` — verify each. Gate finance/sensitive items with `requiredRoles` (string role names) OR carry CASL `{action,subject}` metadata.
- `admin-nav.tsx` (`"use client"`): render `<SidebarNav sections={adminSections} currentPath={usePathname()} linkComponent={Link} onNavigate={closeMobileDrawer} {...accessProps} />`. For `{...accessProps}`: if the portal has a client CASL ability, pass `canAccess={(item) => ability.can(item.action, item.subject)}`; otherwise pass `userRoles={[role]}` + `isSuperuser={role === "super_admin" || role === "admin"}` from props.
- `admin/layout.tsx`: resolve role/ability server-side, pass to `<AdminNav>` via `navSlot`. Replace the flat `NAV_ITEMS`. If the layout currently has no auth, wire the minimal `requireOrgContext()`/role lookup (the TODO) — keep it scoped to what's needed for nav gating; do NOT over-build auth.
- Tests: `admin-nav` renders gated items only for authorized roles, drops empty sections, highlights active. SidebarNav behavior is already unit-tested in Task 1 — AdminNav's test focuses on the access wiring + data.

Build portal + root vitest. Commit (may be 2 commits: data+component, then layout wiring): `feat(portal): role-aware admin sidebar nav on the kit SidebarNav`.

> If the client-side role/ability source requires a larger auth change (e.g. no client ability context exists and packing CASL rules is non-trivial), STOP and report — that's a product/architecture decision, not a guess. A role-string (`profile.role`) gate is the acceptable v1 if CASL-on-client is heavy.

---

## Task 5: Whole-repo verification gate

- Lint: `npx biome check packages/ui/src packages/ui-default/src packages/ui-kit/src apps/platform/src apps/portal/src` → 0 errors (`--write` for format, re-run, commit if changed).
- Unit (CI parity — root vitest): `pnpm exec vitest run packages/ui/src/SidebarNav.test.tsx "apps/platform/src/components/platform-nav.test.tsx" apps/portal/src/components` ; plus `pnpm --filter @playaos/ui exec vitest run`. Ignore the documented pre-existing portal jsdom-gap failures (they fail on `main` too); FLAG any new failure.
- Typecheck: `pnpm build:packages && pnpm --filter @playa-os/platform exec tsc --noEmit && pnpm --filter @playa-os/portal exec tsc --noEmit` → 0 errors. (tsc --noEmit typechecks test files; the Next build does not — run this explicitly.)
- Builds: `pnpm --filter @playa-os/platform run build` + `pnpm --filter @playa-os/portal run build` → succeed.
- Commit any formatting fix.

---

## Self-review (coverage map)
- **Reusable kit element styled like waffles:** Task 1 (`SidebarNav` in `@playaos/ui`, ported classes/accordion, barrel-exported through ui-kit).
- **Role/access-aware, intelligent display:** Task 1 (`canAccess` + `userRoles`/`isSuperuser` fallback + empty-section removal) + Task 4 (portal AdminNav gated by CASL/role — the TODO in admin/layout.tsx).
- **Framework-agnostic SDK reuse:** Task 1 (`currentPath` + `linkComponent` + `onNavigate`, no next dep in the kit).
- **Adoption proves reuse:** Task 2 (platform), Task 3 (portal member), Task 4 (portal admin).
- **Subsumes PLA-667/668/669:** contextual swap (T2), `header` slot for org name (T2/PLA-668), `onNavigate` drawer close (T1/T2/PLA-669).
