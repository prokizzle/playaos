import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import { EditModeProvider } from "@/components/inline-edit/edit-mode-context";
import { EditModeToggle } from "@/components/inline-edit/edit-mode-toggle";
import { UserbackProvider } from "@/components/userback-provider";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

import { PortalAbilityProvider } from "./ability-provider";
import { NotAMember } from "./not-a-member";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  // Storyblok Visual Editor preview: skip auth (third-party cookies blocked in iframe)
  const headerList = await headers();
  if (headerList.get("x-storyblok-preview") === "1") {
    return <div className="min-h-screen bg-base-200">{children}</div>;
  }

  // Resolve org + build ability
  let authContext: Awaited<ReturnType<typeof requireOrgContext>>;
  try {
    authContext = await requireOrgContext();
  } catch {
    // Check if user is authenticated but not a member of this camp
    const { userId } = await auth();
    if (userId) {
      return <NotAMember />;
    }
    redirect("/login");
  }
  const { profileId, orgId, ability } = authContext;

  // Serialize rules for client (CASL ability instances aren't serializable)
  const abilityRules = ability.rules.map((r) => ({
    action: r.action as string,
    subject: r.subject as string,
    inverted: r.inverted ?? false,
  }));

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { role: true, name: true, email: true },
  });

  const isAdmin = profile?.role === "admin" || profile?.role === "super_admin";

  return (
    <PortalAbilityProvider rules={abilityRules}>
      <EditModeProvider>
        <div className="min-h-screen bg-base-200">
          {isAdmin && profile && (
            <UserbackProvider user={{ id: profileId, name: profile.name ?? "", email: profile.email ?? "" }} />
          )}
          {children}
          <EditModeToggle />
        </div>
      </EditModeProvider>
    </PortalAbilityProvider>
  );
}
