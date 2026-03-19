import type { ReactNode } from "react";

import Link from "next/link";

import { Menu, User } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  /** When true, renders a plain <a> tag instead of Next's <Link>.
   * Use for cross-zone links in zone apps that set a basePath. */
  external?: boolean;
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

          {/* Navigation */}
          <nav>
            <ul className="menu w-full">
              {navItems.map((item) => (
                <li key={item.href}>
                  {item.external ? <a href={item.href}>{item.label}</a> : <Link href={item.href}>{item.label}</Link>}
                </li>
              ))}
            </ul>
          </nav>

          {/* Member View Link */}
          <div className="mt-8 border-t pt-4">
            <Link href="/member" className="btn btn-outline w-full">
              <User className="mr-2 h-4 w-4" />
              Member View
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
