import type { ReactNode } from "react";

import { AdminShellLayout, type NavItem } from "@playa-os/ui";
import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Members — PlayaOS",
  description: "Camp member management",
};

// Cross-zone links must use external: true so Next's <Link> doesn't prepend
// basePath ("/admin/members") and produce broken URLs like "/admin/members/admin".
// The Members item uses href "/" (this zone's root) and does NOT need external.
const NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Dashboard", external: true },
  { href: "/", label: "Members" },
  { href: "/admin/applications", label: "Applications", external: true },
  { href: "/admin/shelters", label: "Shelters", external: true },
  { href: "/admin/shifts", label: "Shifts", external: true },
  { href: "/admin/payments", label: "Payments", external: true },
  { href: "/admin/kitchen", label: "Kitchen", external: true },
  { href: "/admin/documents", label: "Documents", external: true },
  { href: "/admin/email", label: "Email", external: true },
  { href: "/admin/calendar", label: "Calendar", external: true },
  { href: "/admin/settings", label: "Settings", external: true },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  // TODO: Fetch org name and profile from API using org context
  return (
    <html lang="en" data-theme="light">
      <body className="min-h-screen bg-base-200">
        <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp Admin" profileName="Admin User">
          {children}
        </AdminShellLayout>
      </body>
    </html>
  );
}
