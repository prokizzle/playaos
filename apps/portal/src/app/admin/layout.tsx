import type { ReactNode } from "react";

import { AdminShellLayout, type NavItem } from "@playaos/ui-kit";

import { AdminProviders } from "./admin-providers";

/**
 * Admin layout — sidebar navigation for camp administrators.
 *
 * TODO: Integrate @playa-os/auth for session/role validation
 * TODO: Fetch profile and org data from API
 * TODO: Implement role-based nav (admin roles: finance, operations, membership)
 */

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

export default function AdminLayout({ children }: { children: ReactNode }) {
  // TODO: Validate admin role via @playa-os/auth
  // TODO: Fetch org name and profile from API
  return (
    <AdminProviders>
      <AdminShellLayout navItems={NAV_ITEMS} orgName="Camp Admin" profileName="Admin User">
        {children}
      </AdminShellLayout>
    </AdminProviders>
  );
}
