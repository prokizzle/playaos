import { type ReactNode, Suspense } from "react";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { normalizeAdminRoles } from "@playa-os/auth";
import { dbAdmin } from "@playa-os/db/client";
import { organizations, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { AdminShellLayout } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";

import { AdminNav } from "@/components/admin-nav";
import { EventContextRouteRefresh } from "@/components/event-context-route-refresh";
import { UserMenu } from "@/components/user-menu";
import { redirectMissingProfileToNoAccess } from "@/lib/auth/no-access";
import { getRequestEventFeatures } from "@/lib/event-features";
import { getGravatarUrl } from "@/lib/gravatar";
import { adminEventOperation, getRequestEventContext } from "@/lib/request-event-context";

import { AdminProviders } from "./admin-providers";

/**
 * Admin layout — sidebar navigation for camp administrators.
 *
 * `requireAdminContext()` enforces admin-level access (throws ForbiddenError for
 * non-admin org members) so a child route that forgets its own gate can't render
 * the admin shell. It returns `role`; we still load `name`/`adminRoles`/
 * `isDeveloper` (not part of its return shape) to drive the nav: full admins
 * (super_admin / admin / isDeveloper) see every item; role-limited users see
 * ungated items plus those matching their `adminRoles` sub-roles. The
 * serializable role props are handed to the client `<AdminNav>` which renders
 * the kit `SidebarNav`.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  let authContext: Awaited<ReturnType<typeof requireAdminContext>> | undefined;
  let forbidden = false;
  try {
    authContext = await requireAdminContext();
  } catch (err) {
    // Only handles AuthError("Profile not found") → redirect to /no-access.
    redirectMissingProfileToNoAccess(err);
    // Members who hit /admin/* should land on the member shell, not the
    // generic error page (ForbiddenError used to bubble to the boundary).
    // redirect() throws NEXT_REDIRECT — call it outside this catch.
    if (err instanceof ForbiddenError) {
      forbidden = true;
    } else {
      throw err;
    }
  }
  if (forbidden) {
    redirect("/member/dashboard");
  }
  if (!authContext) {
    throw new Error("AdminLayout: auth context missing after requireAdminContext");
  }
  const { profileId, orgId, role } = authContext;
  await getRequestEventContext({ orgId, profileId, role }, adminEventOperation(role));

  const [profile, org, eventFeatures] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      columns: {
        name: true,
        firstName: true,
        lastName: true,
        email: true,
        adminRoles: true,
        isDeveloper: true,
        profilePhotoPath: true,
      },
    }),
    dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, orgId),
      columns: { name: true },
    }),
    getRequestEventFeatures("admin"),
  ]);

  // First login: redirect to onboarding if firstName/lastName are empty (default is "")
  const needsOnboarding = !profile?.firstName?.trim() || !profile?.lastName?.trim();

  const isFullAdmin = role === "admin" || role === "super_admin" || profile?.isDeveloper === true;
  // First-time admin: redirect to onboarding if profile incomplete.
  // Skip if already on the onboarding page to avoid redirect loops.
  if (needsOnboarding) {
    const pathname = (await headers()).get("x-pathname") ?? "";
    if (!pathname.startsWith("/admin/onboarding")) {
      redirect("/admin/onboarding");
    }
  }

  const adminRoles = normalizeAdminRoles(profile?.adminRoles);

  return (
    <AdminProviders>
      {/* Soft navigation keeps this layout, so its event-scoped nav (eventFeatures) would go stale
          when the path or ?eventId= changes; refresh it as the member shell does. */}
      <Suspense fallback={null}>
        <EventContextRouteRefresh />
      </Suspense>
      <AdminShellLayout
        memberViewHref="/member/dashboard"
        navSlot={<AdminNav adminRoles={adminRoles} isFullAdmin={isFullAdmin} eventFeatures={eventFeatures} />}
        orgName={org?.name ?? "PlayaOS"}
        profileName={profile?.name ?? "Admin"}
        topbarRight={
          <UserMenu
            name={profile?.name ?? null}
            profilePhotoPath={profile?.profilePhotoPath ?? null}
            gravatarUrl={getGravatarUrl(profile?.email ?? "", 64)}
          />
        }
      >
        {children}
      </AdminShellLayout>
    </AdminProviders>
  );
}
