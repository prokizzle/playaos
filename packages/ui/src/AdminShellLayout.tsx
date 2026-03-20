import type { ReactNode } from "react";

import { Menu, User } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
}

export interface AdminShellLayoutProps {
  navItems: NavItem[];
  orgName: string;
  profileName: string;
  children: ReactNode;
}

/**
 * Shared admin shell layout — DaisyUI drawer with responsive sidebar.
 * Used by the portal container and all zone apps to ensure consistent
 * navigation chrome without duplicating markup.
 */
export function AdminShellLayout({ navItems, orgName, profileName, children }: AdminShellLayoutProps) {
  return (
    <div className="drawer lg:drawer-open">
      <input id="admin-drawer" type="checkbox" className="drawer-toggle" />

      {/* Main content area */}
      <div className="drawer-content flex flex-col">
        {/* Mobile navbar with hamburger */}
        <div className="navbar sticky top-0 z-40 w-full bg-base-200 lg:hidden">
          <div className="flex-none">
            <label htmlFor="admin-drawer" aria-label="open sidebar" className="btn btn-square btn-ghost">
              <Menu className="h-6 w-6" />
            </label>
          </div>
          <div className="flex-1 px-2">
            <span className="font-bold">{orgName}</span>
          </div>
        </div>

        {/* Page content */}
        <main className="flex-1 p-4 md:p-8">{children}</main>
      </div>

      {/* Sidebar drawer */}
      <div className="drawer-side z-50">
        <label htmlFor="admin-drawer" aria-label="close sidebar" className="drawer-overlay" />
        <aside className="min-h-full w-64 bg-base-200 p-4">
          {/* Header */}
          <div className="mb-8">
            <h1 className="font-bold text-xl">{orgName}</h1>
            <p className="text-base-content/60 text-sm">{profileName}</p>
          </div>

          {/* Navigation — plain <a> tags work for both same-zone and cross-zone links.
           * Wrap this component with PrefetchCrossZoneLinks from @vercel/microfrontends
           * in zone apps to enable hover-prefetching of cross-zone assets. */}
          <nav>
            <ul className="menu w-full">
              {navItems.map((item) => (
                <li key={item.href}>
                  <a href={item.href}>{item.label}</a>
                </li>
              ))}
            </ul>
          </nav>

          {/* Member View Link */}
          <div className="mt-8 border-t pt-4">
            <a href="/member" className="btn btn-outline w-full">
              <User className="mr-2 h-4 w-4" />
              Member View
            </a>
          </div>
        </aside>
      </div>
    </div>
  );
}
