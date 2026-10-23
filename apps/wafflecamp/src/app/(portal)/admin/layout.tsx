import Link from "next/link";
import { redirect } from "next/navigation";

import { AdminShellLayout } from "@playaos/ui-kit";
import { Clock, Settings, Shield } from "lucide-react";

import { AdminNav } from "@/components/admin-nav";
import { CommandPalette } from "@/components/command-palette";
import { NotificationToastListener } from "@/components/notification-toast-listener";
import { ToastProvider } from "@/components/ui/toast";
import { UserMenu } from "@/components/user-menu";
import {
  ADMIN_ROLES,
  type AdminRole,
  isSuperAdmin as checkSuperAdmin,
  getAdminRolesFromProfile,
} from "@/lib/auth/abilities";
import { profileHasAdminPortalAccess } from "@/lib/auth/roles";
import { getCurrentMember } from "@/lib/playaos/current-member";
import { playaosPortalOrigin } from "@/lib/playaos/dispositions";
import { globalBackend } from "@/lib/playaos/flag";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const member = await getCurrentMember();

  if (!member) {
    redirect("/login");
  }

  // The auth helpers take the snake_case profile shape.
  const profile = {
    role: member.role,
    admin_roles: member.adminRoles,
    is_developer: member.isDeveloper,
  };

  if (!profileHasAdminPortalAccess(profile)) {
    redirect("/member/dashboard");
  }

  const adminRoles = getAdminRolesFromProfile(profile);
  const isDeveloper = member.isDeveloper;
  const isSuperAdmin = checkSuperAdmin(adminRoles, isDeveloper);

  // Super admins and developers have all roles
  const effectiveRoles: AdminRole[] = isSuperAdmin ? [...ADMIN_ROLES] : adminRoles;
  const portalOrigin = playaosPortalOrigin();

  return (
    <ToastProvider>
      <NotificationToastListener targetRole="admin" />
      <AdminShellLayout
        orgName="W&H Admin"
        profileName={member.name ?? ""}
        navSlot={
          <AdminNav adminRoles={effectiveRoles} isFullAdmin={member.role === "admin"} portalOrigin={portalOrigin} />
        }
        sidebarHeaderExtra={
          isSuperAdmin ? (
            <span className="badge badge-secondary mt-1 text-xs">
              <Shield className="mr-1 h-3 w-3" />
              Super Admin
            </span>
          ) : undefined
        }
        sidebarSections={
          isSuperAdmin ? (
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
          ) : undefined
        }
        memberViewHref="/member/dashboard"
        topbarRight={
          <div className="flex items-center gap-2">
            <kbd
              className="kbd kbd-sm hidden text-base-content/40 lg:inline-flex"
              title="Cmd+K (Mac) or Ctrl+K (Windows/Linux)"
            >
              &#8984;K
            </kbd>
            <UserMenu
              name={member.name ?? ""}
              email={member.email}
              photoUrl={member.profilePhotoPath}
              backend={globalBackend()}
            />
          </div>
        }
      >
        <CommandPalette adminRoles={effectiveRoles} isFullAdmin={member.role === "admin"} portalOrigin={portalOrigin} />
        {children}
      </AdminShellLayout>
    </ToastProvider>
  );
}
