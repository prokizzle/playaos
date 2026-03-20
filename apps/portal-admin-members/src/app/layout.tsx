import type { ReactNode } from "react";

import { AdminShellLayout, type NavItem } from "@playa-os/ui";
import { PrefetchCrossZoneLinks, PrefetchCrossZoneLinksProvider } from "@vercel/microfrontends/next/client";
import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Members — PlayaOS",
  description: "Camp member management",
};

const NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/members", label: "Members" },
  { href: "/admin/applications", label: "Applications" },
  { href: "/admin/shelters", label: "Shelters" },
  { href: "/admin/shifts", label: "Shifts" },
  { href: "/admin/payments", label: "Payments" },
  { href: "/admin/kitchen", label: "Kitchen" },
  { href: "/admin/documents", label: "Documents" },
  { href: "/admin/email", label: "Email" },
  { href: "/admin/calendar", label: "Calendar" },
  { href: "/admin/settings", label: "Settings" },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  // TODO: Fetch org name and profile from API using org context
  return (
    <html lang="en" data-theme="light">
      <body className="min-h-screen bg-base-200">
        <PrefetchCrossZoneLinksProvider>
          <PrefetchCrossZoneLinks />
          <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp Admin" profileName="Admin User">
            {children}
          </AdminShellLayout>
        </PrefetchCrossZoneLinksProvider>
      </body>
    </html>
  );
}
