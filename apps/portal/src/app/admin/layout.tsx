import Link from "next/link";

import { Menu, User } from "lucide-react";

/**
 * Admin layout — sidebar navigation for camp administrators.
 *
 * TODO: Integrate @playa-os/auth for session/role validation
 * TODO: Fetch profile and org data from API
 * TODO: Implement role-based nav (admin roles: finance, operations, membership)
 */

const NAV_ITEMS = [
  { href: "/admin", label: "Dashboard", icon: "LayoutDashboard" },
  { href: "/admin/members", label: "Members", icon: "Users" },
  { href: "/admin/applications", label: "Applications", icon: "FileText" },
  { href: "/admin/shelters", label: "Shelters", icon: "Home" },
  { href: "/admin/shifts", label: "Shifts", icon: "Clock" },
  { href: "/admin/payments", label: "Payments", icon: "CreditCard" },
  { href: "/admin/kitchen", label: "Kitchen", icon: "ChefHat" },
  { href: "/admin/documents", label: "Documents", icon: "FileCheck" },
  { href: "/admin/email", label: "Email", icon: "Mail" },
  { href: "/admin/calendar", label: "Calendar", icon: "Calendar" },
  { href: "/admin/settings", label: "Settings", icon: "Settings" },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  // TODO: Validate admin role via @playa-os/auth
  // TODO: Fetch org name and profile from API
  const orgName = "Camp Admin";
  const profileName = "Admin User";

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
            {/* TODO: Show super_admin badge based on role */}
          </div>

          {/* Navigation */}
          <nav>
            <ul className="menu w-full">
              {NAV_ITEMS.map((item) => (
                <li key={item.href}>
                  <Link href={item.href}>{item.label}</Link>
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

          {/* TODO: Sign out button via @playa-os/auth */}
          <div className="mt-auto pt-4">
            <button type="button" className="btn btn-ghost w-full">
              Sign Out
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
