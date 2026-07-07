import type { ReactNode } from "react";

import { normalizeAdminRoles } from "@playa-os/auth";
import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { and, eq } from "drizzle-orm";

import { SettingsNav } from "./settings-nav";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { profileId, orgId, role } = await requireAdminContext();

  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { adminRoles: true, isDeveloper: true },
  });

  const isFullAdmin = role === "admin" || role === "super_admin" || profile?.isDeveloper === true;
  const isSuperAdmin = role === "super_admin";
  const adminRoles = normalizeAdminRoles(profile?.adminRoles);

  return (
    <div className="flex min-h-0 gap-8">
      <aside className="w-52 shrink-0">
        <SettingsNav adminRoles={adminRoles} isFullAdmin={isFullAdmin} isSuperAdmin={isSuperAdmin} />
      </aside>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
