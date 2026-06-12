# Member Onboarding Full-Page Gates Design

## Problem

When a member has not yet completed onboarding (attendance confirmation, document signing, profile completion, or shelter wizard), the current `MemberShellLayout` renders the full sidebar with `<MemberNav />` alongside the gate content. This creates visual clutter and can confuse members who shouldn't see portal navigation before they've finished onboarding.

## Goal

Make all onboarding gates render as full-page experiences: no sidebar, no `<MemberNav />`, only a persistent top navbar with the camp logo and `<UserMenu />`.

## Design

### Gate Shell Layout

Create `apps/portal/src/components/gate-shell-layout.tsx` — a minimal layout shell for onboarding gates.

**Props:**

```ts
interface GateShellLayoutProps {
  navbarLogo: ReactNode;
  userMenuSlot: ReactNode;
  children: ReactNode;
}
```

**Structure:**

```tsx
<div className="flex flex-col min-h-screen">
  <nav className="navbar sticky top-0 z-40 w-full bg-base-200">
    <div className="flex-1 px-2">{navbarLogo}</div>
    <div className="flex-none">{userMenuSlot}</div>
  </nav>
  <main className="flex-1 p-4 md:p-8">{children}</main>
</div>
```

**Key decisions:**
- No drawer, no sidebar, no hamburger toggle — gates are single-page flows, navigation is not needed
- Navbar is `sticky top-0` and `bg-base-200` matching `MemberShellLayout` for visual consistency
- `UserMenu` persists so members can sign out or access account settings during onboarding
- `flex flex-col min-h-screen` ensures the layout fills the viewport even when gate content is short

### Layout Conditional Wrapping

In `apps/portal/src/app/member/layout.tsx`, after computing all gate conditions:

```ts
const isGateActive =
  needsPasswordSetup ||
  needsAttendanceConfirmation ||
  hasUnsignedDocs ||
  hasIncompleteProfile ||
  needsShelterWizard;
```

When `isGateActive` is true, wrap `mainContent` in `<GateShellLayout>` with the same `navbarLogo` and `userMenuSlot`. When false, use the existing `<MemberShellLayout>` with all its slots (sidebar logo, profile name, `<MemberNav />`, admin panel link).

Both shells continue to be wrapped by `<MemberProviders>` and `<ToastProvider>` — provider composition is unchanged.

### Gate Visual Consistency

Individual gate components (`AttendanceGate`, `DocumentSigningGate`, `ProfileGate`, `ShelterWizard`) do not change. Each already renders a large centered card with the camp logo and form actions. The new shell simply removes the surrounding sidebar so the gate content owns the full page width.

### Accessibility

- `<main>` is the single top-level content landmark (no competing `<aside>` from the sidebar)
- `sticky` navbar ensures `UserMenu` is always reachable via keyboard without scrolling
- No changes to `UserMenu` or gate component accessibility

### Testing

**Unit test:** `apps/portal/src/components/gate-shell-layout.test.tsx`
- Renders navbar logo and user menu slot
- Does not render sidebar or hamburger
- Renders children inside `<main>`

**E2E:** Update `e2e/smoke/member-shell.member.spec.ts`
- Verify no sidebar nav is visible when attendance gate is shown (member with no `attendanceResponse`)
- Verify `<UserMenu>` is still present in the navbar

## Out of Scope

- Changes to individual gate components (content, styling, actions)
- Changes to `MemberShellLayout` or `AdminShellLayout`
- Changes to `UserMenu` or sign-out flow
- Mobile-specific gate layouts (gates are already responsive)
