import { type ReactNode, useId } from "react";

import { User } from "lucide-react";

import { DrawerHamburger } from "./internal/DrawerHamburger";
import { DrawerLink } from "./internal/DrawerLink";

export interface NavItem {
  href: string;
  label: string;
  /** Optional icon rendered before the label inside the Link. */
  icon?: ReactNode;
}

export interface AdminShellLayoutProps {
  /** Use div when the host already provides the page main landmark. */
  contentAs?: "main" | "div";
  /**
   * Items rendered as the default sidebar nav. Ignored when `navSlot`
   * is provided (and truthy). Both `navItems` and `navSlot` are
   * optional — omit both to render a sidebar without a nav section.
   */
  navItems?: NavItem[];
  /**
   * Replaces the default `navItems.map(...)` rendering. Use this when
   * the consumer's nav has logic the kit shouldn't model — feature
   * gates, role-based filtering, expandable sections, current-route
   * highlighting, etc. (e.g. portal `<AdminNav>`). When provided,
   * `navItems` is ignored.
   */
  navSlot?: ReactNode;
  orgName: string;
  profileName: string;
  /**
   * Rendered after `<p>{profileName}</p>` in the sidebar header. Use
   * for badges or status pills (e.g. "Super Admin"). Header layout
   * stays vertical-stack — drop in a `<span className="badge ...">` or
   * similar.
   */
  sidebarHeaderExtra?: ReactNode;
  /**
   * Rendered between the main nav and the Member View link block. Use
   * for additional nav sections that should sit below the main nav but
   * above the cross-portal link (e.g. "Advanced Settings", "Cron &
   * Reminders" rendered conditionally for super admins).
   */
  sidebarSections?: ReactNode;
  /**
   * Rendered at the very bottom of the sidebar, below Member View.
   * Use for Sign Out or other terminal actions. Falls into the
   * sticky-bottom slot via `mt-auto pt-4`.
   */
  sidebarFooter?: ReactNode;
  /**
   * Member View link destination. Defaults to `/member`. Set when the
   * consumer's member portal lives at a different path (e.g.
   * `/member/dashboard`).
   */
  memberViewHref?: string;
  /** Member View link label. Defaults to "Member View". */
  memberViewLabel?: ReactNode;
  /**
   * Suppresses the Member View link entirely. Use when the consumer
   * doesn't have a corresponding member portal.
   */
  hideMemberView?: boolean;
  /**
   * Rendered in the top-right of the sticky navbar. When provided the
   * navbar is always visible (not mobile-only); the hamburger and org
   * name title are hidden on `md+` so they don't compete with the
   * sidebar. Use for a user avatar/dropdown menu.
   */
  topbarRight?: ReactNode;
  children: ReactNode;
}

/**
 * Shared admin shell layout — DaisyUI drawer with responsive sidebar.
 *
 * The default chrome covers the simple case (org name, profile name,
 * a flat list of nav items, a Member View link). Slots
 * (`sidebarHeaderExtra`, `sidebarSections`, `sidebarFooter`, `navSlot`)
 * extend without forcing the consumer to fork the layout.
 *
 * For provider wrappers (toast contexts, notification listeners),
 * wrap `<AdminShellLayout>` in JSX from the consumer side — the kit
 * doesn't ship a "provider slot" because consumers compose those
 * naturally outside the layout.
 */
export function AdminShellLayout({
  contentAs: Content = "main",
  navItems,
  navSlot,
  orgName,
  profileName,
  sidebarHeaderExtra,
  sidebarSections,
  sidebarFooter,
  memberViewHref = "/member",
  memberViewLabel = "Member View",
  hideMemberView = false,
  topbarRight,
  children,
}: AdminShellLayoutProps) {
  // useId so two AdminShellLayouts on the same page don't collide on a
  // hardcoded `id="admin-drawer"`. SSR-safe — same id across server and
  // client. The sidebar id is derived so DrawerHamburger can wire
  // aria-controls at the disclosed region (the <aside>) instead of at
  // the hidden checkbox.
  const drawerId = useId();
  const sidebarId = `${drawerId}-sidebar`;
  return (
    <div className="drawer md:drawer-open">
      <input id={drawerId} type="checkbox" className="drawer-toggle" />

      {/* Main content area */}
      <div className="drawer-content flex flex-col">
        {/* Navbar — always visible when topbarRight is set, mobile-only otherwise */}
        <div className={`navbar sticky top-0 z-40 w-full bg-base-200${topbarRight ? "" : " md:hidden"}`}>
          <div className={topbarRight ? "flex-none md:hidden" : "flex-none"}>
            <DrawerHamburger drawerInputId={drawerId} controlledRegionId={sidebarId} />
          </div>
          <div className="flex-1 px-2">
            <span className={`font-bold${topbarRight ? " md:hidden" : ""}`}>{orgName}</span>
          </div>
          {topbarRight && <div className="flex-none">{topbarRight}</div>}
        </div>

        {/* Page content */}
        <Content className="flex-1 p-4 md:p-8">{children}</Content>
      </div>

      {/* Sidebar drawer */}
      <div className="drawer-side z-50">
        <label htmlFor={drawerId} aria-label="close sidebar" className="drawer-overlay" />
        <aside id={sidebarId} className="flex min-h-full w-64 flex-col bg-base-200 p-4">
          {/* Header */}
          <div className="mb-8">
            <h1 className="font-bold text-xl">{orgName}</h1>
            <p className="text-base-content/60 text-sm">{profileName}</p>
            {sidebarHeaderExtra}
          </div>

          {/* Nav — truthy `navSlot` wins when both are provided so
              consumers don't accidentally render two navs side-by-side.
              Truthy check (not `??`) because the common conditional
              pattern `navSlot={flag && <AdminNav/>}` evaluates to
              `false` when the flag is off; with `??` that `false`
              would suppress the default `navItems` rendering and leave
              the sidebar empty. */}
          {navSlot ? (
            navSlot
          ) : (
            <nav>
              <ul className="menu w-full">
                {navItems?.map((item) => (
                  <li key={item.href}>
                    <DrawerLink drawerInputId={drawerId} href={item.href}>
                      {item.icon}
                      {item.label}
                    </DrawerLink>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          {sidebarSections}

          {!hideMemberView && (
            <div className="mt-8 border-t pt-4">
              <DrawerLink drawerInputId={drawerId} href={memberViewHref} className="btn btn-outline w-full">
                <User className="mr-2 h-4 w-4" />
                {memberViewLabel}
              </DrawerLink>
            </div>
          )}

          {sidebarFooter && <div className="mt-auto pt-4">{sidebarFooter}</div>}
        </aside>
      </div>
    </div>
  );
}
