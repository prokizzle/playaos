import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

import { and, eq } from "drizzle-orm";
import { Clock, Menu, Settings, Shield, User } from "lucide-react";

import { AdminNav } from "@/components/admin-nav";
import { NotificationToastListener } from "@/components/notification-toast-listener";
import { SignOutButton } from "@/components/sign-out-button";
import { ToastProvider } from "@/components/ui/toast";
import { requireClerkAuth } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";

// Roles with admin access (hierarchy: super_admin > admin)
const ADMIN_ROLES = ["admin", "super_admin"];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Storyblok Visual Editor preview: skip auth and render children only
  // (third-party cookies blocked in iframe, so session auth can't work)
  const headerList = await headers();
  if (headerList.get("x-storyblok-preview") === "1") {
    return <main className="flex-1 p-4 md:p-8">{children}</main>;
  }

  let clerkUserId: string;
  let clerkOrgId: string;
  try {
    const auth = await requireClerkAuth();
    clerkUserId = auth.clerkUserId;
    clerkOrgId = auth.clerkOrgId;
  } catch {
    redirect("/login");
  }

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.clerkOrgId, clerkOrgId),
  });

  if (!org) {
    redirect("/login");
  }

  const profileData = await db.query.profiles.findFirst({
    where: and(eq(profiles.clerkUserId, clerkUserId), eq(profiles.orgId, org.id)),
    columns: {
      name: true,
      email: true,
      role: true,
      adminRoles: true,
      isDeveloper: true,
    },
  });

  const profile = profileData ?? null;

  // Get admin roles (finance, operations, membership)
  const adminRoles = (profile?.adminRoles as string[] | null) ?? [];

  // Developers get super_admin-equivalent access (all roles)
  const isDeveloper = profile?.isDeveloper === true;

  // Super admins and developers have all roles
  const effectiveRoles =
    profile?.role === "super_admin" || isDeveloper ? ["finance", "operations", "membership"] : adminRoles;

  // Check for admin-level access:
  // - Traditional admin/super_admin role, OR
  // - Has any admin_roles (e.g., finance-only access), OR
  // - Is a developer (portal access override)
  const hasAdminAccess = ADMIN_ROLES.includes(profile?.role ?? "") || adminRoles.length > 0 || isDeveloper;

  if (!profile || !hasAdminAccess) {
    redirect("/member/dashboard");
  }

  const isSuperAdmin = profile.role === "super_admin" || isDeveloper;

  return (
    <ToastProvider>
      <NotificationToastListener targetRole="admin" />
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
              <span className="font-bold">W&H Admin</span>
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
              <h1 className="font-bold text-xl">W&H Admin</h1>
              <p className="text-base-content/60 text-sm">{profile.name}</p>
              {isSuperAdmin && (
                <span className="badge badge-secondary mt-1 text-xs">
                  <Shield className="mr-1 h-3 w-3" />
                  Super Admin
                </span>
              )}
            </div>

            {/* Navigation */}
            <AdminNav adminRoles={effectiveRoles} isFullAdmin={ADMIN_ROLES.includes(profile?.role ?? "")} />

            {/* Super Admin Only: Advanced Settings */}
            {isSuperAdmin && (
              <div className="mt-4 border-t pt-4">
                <Link href="/admin/settings" className="btn btn-ghost w-full justify-start">
                  <Settings className="mr-2 h-4 w-4" />
                  Advanced Settings
                </Link>
                <Link href="/admin/settings/cron" className="btn btn-ghost w-full justify-start">
                  <Clock className="mr-2 h-4 w-4" />
                  Cron & Reminders
                </Link>
              </div>
            )}

            {/* Member View Link */}
            <div className="mt-8 border-t pt-4">
              <Link href="/member/dashboard" className="btn btn-outline mb-2 w-full">
                <User className="mr-2 h-4 w-4" />
                Member View
              </Link>
            </div>

            {/* Sign Out */}
            <div className="mt-auto pt-4">
              <SignOutButton />
            </div>
          </aside>
        </div>
      </div>
    </ToastProvider>
  );
}
