import { type ReactNode, useId } from "react";

import { DrawerHamburger } from "./internal/DrawerHamburger";

export interface MemberShellLayoutProps {
  /**
   * Logo for the mobile navbar (left of the navbar). Typically a
   * compact size — the navbar is fixed-height (`navbar` from DaisyUI
   * gives ~64px), so size your `<Image>` to fit (e.g. `className="h-8 w-auto"`).
   */
  navbarLogo: ReactNode;
  /**
   * Logo for the sidebar header. Typically larger than the navbar
   * variant since the sidebar header has more vertical room
   * (e.g. `className="w-[180px]"`). Pass the same `<Image>` with
   * different sizing if your two contexts share the asset.
   */
  sidebarLogo: ReactNode;
  /**
   * Sidebar secondary line below the logo. Member name typically.
   * Optional because some early-onboarding states may not yet have a
   * resolved profile name.
   */
  profileName?: string;
  /**
   * Navbar right slot — typically `<UserMenu />`. Persistent on both
   * mobile and desktop because UserMenu owns sign-out + profile entry,
   * which the member sidebar deliberately does NOT include (vs admin
   * which puts Sign Out in the sidebar footer).
   */
  userMenuSlot: ReactNode;
  /**
   * Sidebar nav. Typically `<MemberNav />`. The kit doesn't model
   * member nav structure — feature gating, current-route highlighting,
   * etc. live in the consumer component.
   */
  nav: ReactNode;
  /**
   * Optional sidebar footer rendered below the nav (no flex push to
   * bottom — the member sidebar's footer use case is typically a
   * conditional cross-portal link, not a sticky terminal action).
   */
  sidebarFooter?: ReactNode;
  children: ReactNode;
  /** Use div when an enclosing application layout already owns the main landmark. */
  contentAs?: "main" | "div";
}

/**
 * Member portal layout shell — DaisyUI drawer with a logo-led sidebar
 * and a persistent top navbar that holds `userMenuSlot`.
 *
 * Sibling to `AdminShellLayout`; the shapes are intentionally different:
 * - Member uses an image logo as the brand identity (vs admin's text
 *   `orgName` + `profileName` in the sidebar header).
 * - Member's top navbar is persistent and holds `<UserMenu />` (vs
 *   admin's mobile-only navbar with hamburger + org name only).
 * - Member has no Sign Out slot in the sidebar — the navbar's UserMenu
 *   handles sign-out and profile actions.
 *
 * The two shells could share a lower-level `DrawerShell` primitive in
 * the future if a third member-like layout appears; for now the
 * duplication is deliberately accepted to keep each shell's API focused.
 */
export function MemberShellLayout({
  navbarLogo,
  sidebarLogo,
  profileName,
  userMenuSlot,
  nav,
  sidebarFooter,
  children,
  contentAs: Content = "main",
}: MemberShellLayoutProps) {
  // useId so two MemberShellLayouts on the same page (e.g. nested or
  // server-rendered then client-rehydrated) don't collide on a hardcoded
  // `id="member-drawer"`. SSR-safe — same id across server and client.
  // The sidebar id is derived so DrawerHamburger can wire aria-controls
  // at the disclosed region (the <aside>) instead of at the hidden
  // checkbox.
  const drawerId = useId();
  const sidebarId = `${drawerId}-sidebar`;
  return (
    <div className="drawer lg:drawer-open">
      <input id={drawerId} type="checkbox" className="drawer-toggle" />

      {/* Main content area */}
      <div className="drawer-content flex flex-col">
        {/* Persistent top navbar (mobile + desktop) */}
        <div className="navbar sticky top-0 z-40 w-full bg-base-200">
          <div className="flex-none lg:hidden">
            <DrawerHamburger drawerInputId={drawerId} controlledRegionId={sidebarId} />
          </div>
          {/* Mobile-only logo. Desktop hides this and pushes UserMenu to
              the right via the empty spacer below. */}
          <div className="flex-1 px-2 lg:hidden">{navbarLogo}</div>
          <div className="hidden flex-1 lg:block" />
          <div className="flex-none">{userMenuSlot}</div>
        </div>

        {/* Page content */}
        <Content className="flex-1 p-4 md:p-8">{children}</Content>
      </div>

      {/* Sidebar drawer */}
      <div className="drawer-side z-50">
        <label htmlFor={drawerId} aria-label="close sidebar" className="drawer-overlay" />
        <aside id={sidebarId} className="min-h-full w-64 bg-base-200 p-4">
          {/* Header — sidebar logo (typically larger than the navbar
              variant) above optional profile name */}
          <div className="mb-8">
            {sidebarLogo}
            {profileName && <p className="text-base-content/60 text-sm">{profileName}</p>}
          </div>

          {nav}

          {sidebarFooter && <div className="mt-8 border-t pt-4">{sidebarFooter}</div>}
        </aside>
      </div>
    </div>
  );
}
