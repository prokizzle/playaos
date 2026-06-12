# Member Onboarding Full-Page Gates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `/linear-superpowers subagent-driven-development` (recommended) or `/linear-superpowers executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task must include Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** Make all onboarding gates (attendance, document signing, profile, shelter wizard) render as full-page experiences with no sidebar, only a top navbar with the camp logo and UserMenu.

**Architecture:** Create a new `GateShellLayout` component that renders a minimal top-navbar-only shell. Modify the existing `member/layout.tsx` to conditionally wrap content in `GateShellLayout` when any onboarding gate is active, or in the existing `MemberShellLayout` when onboarding is complete.

**Tech Stack:** React, TypeScript, Next.js App Router, DaisyUI, Tailwind CSS, `@playaos/ui-kit`, Vitest, Playwright

---

## File Structure

| File | Action | Responsibility |
|------|--------|--------------|
| `apps/portal/src/components/gate-shell-layout.tsx` | Create | Minimal layout shell: top navbar (logo + UserMenu), no sidebar, no drawer |
| `apps/portal/src/components/gate-shell-layout.test.tsx` | Create | Unit test: navbar renders, sidebar does not, children render in `<main>` |
| `apps/portal/src/app/member/layout.tsx` | Modify | Add `isGateActive` boolean; conditionally render `GateShellLayout` or `MemberShellLayout` |
| `e2e/smoke/member-shell.member.spec.ts` | Modify | Add test: no sidebar nav when attendance gate is shown |

---

### Task 1: GateShellLayout Component

**Files:**
- Create: `apps/portal/src/components/gate-shell-layout.tsx`
- Test: `apps/portal/src/components/gate-shell-layout.test.tsx`

**Dependencies:** None

**Verification:** `pnpm test -- --run gate-shell-layout`

**Approval Gate:** none

**Linear Sync:** None (spec-level task, no Linear issue)

- [ ] **Step 1: Write the failing test**

Create `apps/portal/src/components/gate-shell-layout.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GateShellLayout } from "./gate-shell-layout";

describe("GateShellLayout", () => {
  it("renders navbar logo and user menu", () => {
    render(
      <GateShellLayout
        navbarLogo={<div data-testid="navbar-logo">Logo</div>}
        userMenuSlot={<div data-testid="user-menu">Menu</div>}
      >
        <div data-testid="content">Gate Content</div>
      </GateShellLayout>,
    );

    expect(screen.getByTestId("navbar-logo")).toBeInTheDocument();
    expect(screen.getByTestId("user-menu")).toBeInTheDocument();
  });

  it("does not render a sidebar or hamburger", () => {
    render(
      <GateShellLayout
        navbarLogo={<div>Logo</div>}
        userMenuSlot={<div>Menu</div>}
      >
        <div>Gate Content</div>
      </GateShellLayout>,
    );

    expect(screen.queryByLabelText("open sidebar")).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("renders children inside main", () => {
    render(
      <GateShellLayout
        navbarLogo={<div>Logo</div>}
        userMenuSlot={<div>Menu</div>}
      >
        <div data-testid="content">Gate Content</div>
      </GateShellLayout>,
    );

    const main = screen.getByRole("main");
    expect(main).toBeInTheDocument();
    expect(main).toContainElement(screen.getByTestId("content"));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test -- --run gate-shell-layout`

Expected: FAIL with "GateShellLayout is not defined" or module not found

- [ ] **Step 3: Implement GateShellLayout**

Create `apps/portal/src/components/gate-shell-layout.tsx`:

```tsx
import type { ReactNode } from "react";

export interface GateShellLayoutProps {
  navbarLogo: ReactNode;
  userMenuSlot: ReactNode;
  children: ReactNode;
}

/**
 * Minimal layout shell for onboarding gates.
 *
 * Renders a persistent top navbar with the camp logo and UserMenu,
 * but no sidebar, no drawer, and no navigation. Used when a member
 * has not yet completed onboarding (attendance, documents, profile,
 * or shelter wizard).
 */
export function GateShellLayout({ navbarLogo, userMenuSlot, children }: GateShellLayoutProps) {
  return (
    <div className="flex min-h-screen flex-col">
      <nav className="navbar sticky top-0 z-40 w-full bg-base-200">
        <div className="flex-1 px-2">{navbarLogo}</div>
        <div className="flex-none">{userMenuSlot}</div>
      </nav>
      <main className="flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm test -- --run gate-shell-layout`

Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add apps/portal/src/components/gate-shell-layout.tsx apps/portal/src/components/gate-shell-layout.test.tsx
git commit -m "feat(portal): add GateShellLayout for full-page onboarding gates"
```

---

### Task 2: Conditional Layout Wrapping in Member Layout

**Files:**
- Modify: `apps/portal/src/app/member/layout.tsx`
- Test: `apps/portal/src/app/member/layout.test.tsx` (if it exists — verify before writing)

**Dependencies:** Task 1 (GateShellLayout must exist)

**Verification:** `pnpm --filter @playa-os/portal run build` passes

**Approval Gate:** none

**Linear Sync:** None

- [ ] **Step 1: Read current member layout to verify lines**

Run: `cat apps/portal/src/app/member/layout.tsx`

Expected: Shows the layout with gate condition checks and the `return` block wrapping `mainContent` in `<MemberShellLayout>`.

- [ ] **Step 2: Add isGateActive and import GateShellLayout**

Add the import near the top of `apps/portal/src/app/member/layout.tsx`:

```tsx
import { GateShellLayout } from "@/components/gate-shell-layout";
```

After the `needsShelterWizard` block and before `// Determine what to render in the main content area`, add:

```tsx
const isGateActive =
  needsPasswordSetup ||
  needsAttendanceConfirmation ||
  hasUnsignedDocs ||
  hasIncompleteProfile ||
  needsShelterWizard;
```

- [ ] **Step 3: Replace the return block with conditional shell rendering**

Replace the entire `return (...)` block in `apps/portal/src/app/member/layout.tsx`:

Old:
```tsx
  return (
    // ToastProvider + NotificationToastListener wrap the kit shell — the kit
    // doesn't ship a "provider slot" because consumers compose those naturally
    // outside the layout (see MemberShellLayout JSDoc).
    <MemberProviders>
      <ToastProvider>
        <NotificationToastListener targetRole="member" />
        <MemberShellLayout
          navbarLogo={<Image src={logo.src} alt={logo.alt} width={927} height={888} className="h-8 w-auto" priority />}
          sidebarLogo={<Image src={logo.src} alt={logo.alt} width={927} height={888} className="w-[180px]" priority />}
          profileName={profile?.name ?? undefined}
          userMenuSlot={
            <UserMenu
              name={profile?.name ?? null}
              profilePhotoPath={profile?.profilePhotoPath ?? null}
              gravatarUrl={getGravatarUrl(profile?.email ?? "", 64)}
            />
          }
          nav={<MemberNav />}
          sidebarFooter={
            isAdmin && (
              <Button asChild variant="outline" className="w-full">
                <Link href="/admin/dashboard">Admin Panel</Link>
              </Button>
            )
          }
        >
          {mainContent}
        </MemberShellLayout>
      </ToastProvider>
    </MemberProviders>
  );
```

New:
```tsx
  const navbarLogo = (
    <Image src={logo.src} alt={logo.alt} width={927} height={888} className="h-8 w-auto" priority />
  );

  const userMenuSlot = (
    <UserMenu
      name={profile?.name ?? null}
      profilePhotoPath={profile?.profilePhotoPath ?? null}
      gravatarUrl={getGravatarUrl(profile?.email ?? "", 64)}
    />
  );

  return (
    <MemberProviders>
      <ToastProvider>
        <NotificationToastListener targetRole="member" />
        {isGateActive ? (
          <GateShellLayout navbarLogo={navbarLogo} userMenuSlot={userMenuSlot}>
            {mainContent}
          </GateShellLayout>
        ) : (
          <MemberShellLayout
            navbarLogo={navbarLogo}
            sidebarLogo={<Image src={logo.src} alt={logo.alt} width={927} height={888} className="w-[180px]" priority />}
            profileName={profile?.name ?? undefined}
            userMenuSlot={userMenuSlot}
            nav={<MemberNav />}
            sidebarFooter={
              isAdmin && (
                <Button asChild variant="outline" className="w-full">
                  <Link href="/admin/dashboard">Admin Panel</Link>
                </Button>
              )
            }
          >
            {mainContent}
          </MemberShellLayout>
        )}
      </ToastProvider>
    </MemberProviders>
  );
```

- [ ] **Step 4: Build portal app**

Run: `pnpm --filter @playa-os/portal run build`

Expected: Build succeeds with no TypeScript or compilation errors

- [ ] **Step 5: Commit**

```bash
git add apps/portal/src/app/member/layout.tsx
git commit -m "feat(portal): use GateShellLayout for active onboarding gates"
```

---

### Task 3: E2E Test Update

**Files:**
- Modify: `e2e/smoke/member-shell.member.spec.ts`

**Dependencies:** Task 2 (layout conditional wrapping must be in place)

**Verification:** `pnpm test:e2e --project=member e2e/smoke/member-shell.member.spec.ts`

**Approval Gate:** none

**Linear Sync:** None

- [ ] **Step 1: Read current E2E spec**

Run: `cat e2e/smoke/member-shell.member.spec.ts`

Expected: Shows existing member shell tests. Note the structure for adding a new test.

- [ ] **Step 2: Add gate shell test**

Append a new test block to `e2e/smoke/member-shell.member.spec.ts` (or add within the existing `describe`):

```ts
  test("gate shell hides sidebar nav when attendance gate is shown", async ({ page, authenticateAs }) => {
    // Authenticate as a member who has not answered attendance
    await authenticateAs("member");
    await page.goto("/member/dashboard");

    // Attendance gate should be visible (the h1 text from AttendanceGate)
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();

    // Sidebar navigation should NOT be visible — no MemberNav links
    await expect(page.getByRole("link", { name: "Dashboard" })).not.toBeVisible();

    // UserMenu should still be present in the navbar
    await expect(page.getByRole("button", { name: /menu/i })).toBeVisible();
  });
```

If `authenticateAs("member")` does not produce a user without attendance data, you may need to use a fixture or seed that creates such a member. Check `e2e/fixtures/auth-fixtures.ts` for available authentication roles.

- [ ] **Step 3: Run E2E test**

Run: `pnpm test:e2e --project=member e2e/smoke/member-shell.member.spec.ts`

Expected: Test passes (or fails due to fixture data, in which case adjust the fixture role)

- [ ] **Step 4: Commit**

```bash
git add e2e/smoke/member-shell.member.spec.ts
git commit -m "test(e2e): verify gate shell hides sidebar nav during onboarding"
```

---

### Task 4: Final Verification

**Files:**
- None (verification only)

**Dependencies:** Tasks 1, 2, 3

**Verification:** All checks pass

**Approval Gate:** none

**Linear Sync:** None

- [ ] **Step 1: Run unit tests**

Run: `pnpm test -- --run gate-shell-layout`

Expected: PASS

- [ ] **Step 2: Build portal app**

Run: `pnpm --filter @playa-os/portal run build`

Expected: Build succeeds with zero errors

- [ ] **Step 3: Run Biome lint**

Run: `npx biome check apps/portal/src/components/gate-shell-layout.tsx apps/portal/src/components/gate-shell-layout.test.tsx apps/portal/src/app/member/layout.tsx e2e/smoke/member-shell.member.spec.ts`

Expected: No errors, no warnings

- [ ] **Step 4: Commit any biome fixes**

If Biome reports formatting issues:

```bash
npx biome check --write apps/portal/src/components/gate-shell-layout.tsx apps/portal/src/components/gate-shell-layout.test.tsx apps/portal/src/app/member/layout.tsx e2e/smoke/member-shell.member.spec.ts
git add -A
git commit -m "style: biome formatting fixes"
```

---

## Spec Coverage Check

| Spec Requirement | Task | Status |
|-----------------|------|--------|
| Create `GateShellLayout` component | Task 1 | Covered |
| Top navbar with logo + UserMenu | Task 1 | Covered |
| No sidebar, no drawer, no hamburger | Task 1 | Covered |
| Conditional wrapping in `member/layout.tsx` | Task 2 | Covered |
| `isGateActive` boolean for all 4 gates | Task 2 | Covered |
| Unit test for `GateShellLayout` | Task 1 | Covered |
| E2E test for no sidebar during gate | Task 3 | Covered |
| Biome + build + test verification | Task 4 | Covered |

**No gaps found.**

## Placeholder Scan

- No "TBD", "TODO", "implement later", or "fill in details" found
- No vague instructions like "add appropriate error handling" found
- All test code is explicit and complete
- All file paths are exact

## Type Consistency Check

- `GateShellLayoutProps` uses `ReactNode` throughout — consistent with `MemberShellLayoutProps`
- `navbarLogo` and `userMenuSlot` variable names match the prop names they are passed to
- `isGateActive` is a `boolean` used in a ternary expression — type-safe

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-06-11-member-onboarding-full-page-gates.md`. Two execution options:

**1. Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks, fast iteration, and respect task-level approval gates

**2. Inline Execution** — Execute tasks in this session using `executing-plans`, bounded execution with approval stops and explicit sync points

Which approach?
