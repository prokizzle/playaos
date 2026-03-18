import Link from "next/link";

import { Menu } from "lucide-react";

/**
 * Member layout — sidebar navigation for camp members.
 *
 * TODO: Integrate @playa-os/auth for session validation
 * TODO: Fetch profile data from API
 * TODO: Implement onboarding gates (attendance, documents, profile, shelter wizard)
 */

const NAV_ITEMS = [
  { href: "/member", label: "Dashboard" },
  { href: "/member/profile", label: "My Profile" },
  { href: "/member/shelter", label: "Shelter" },
  { href: "/member/pay-dues", label: "Pay Dues" },
  { href: "/member/documents", label: "Documents" },
  { href: "/member/checklist", label: "Checklist" },
];

export default function MemberLayout({ children }: { children: React.ReactNode }) {
  // TODO: Validate auth via @playa-os/auth
  // TODO: Fetch profile and camp branding from API
  // TODO: Implement onboarding gates before showing children
  const profileName = "Member";

  return (
    <div className="drawer lg:drawer-open">
      <input id="member-drawer" type="checkbox" className="drawer-toggle" />

      {/* Main content area */}
      <div className="drawer-content flex flex-col">
        {/* Mobile navbar with hamburger */}
        <div className="navbar sticky top-0 z-40 w-full bg-base-200 lg:hidden">
          <div className="flex-none">
            <label htmlFor="member-drawer" aria-label="open sidebar" className="btn btn-square btn-ghost">
              <Menu className="h-6 w-6" />
            </label>
          </div>
          <div className="flex-1 px-2">
            {/* TODO: Camp logo from org branding */}
            <span className="font-bold">Camp Portal</span>
          </div>
        </div>

        {/* Page content */}
        <main className="flex-1 p-4 md:p-8">{children}</main>
      </div>

      {/* Sidebar drawer */}
      <div className="drawer-side z-50">
        <label htmlFor="member-drawer" aria-label="close sidebar" className="drawer-overlay" />
        <aside className="min-h-full w-64 bg-base-200 p-4">
          {/* Header */}
          <div className="mb-8">
            {/* TODO: Camp logo from org branding */}
            <h1 className="font-bold text-xl">Camp Portal</h1>
            <p className="text-base-content/60 text-sm">{profileName}</p>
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

          {/* TODO: Show admin panel link if user has admin role */}
          <div className="mt-8 border-t pt-4">
            <Link href="/admin" className="btn btn-outline w-full">
              Admin Panel
            </Link>
          </div>

          {/* TODO: Sign out button via @playa-os/auth */}
          <div className="mt-auto pt-8">
            <button type="button" className="btn btn-ghost w-full">
              Sign Out
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
