import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import { EditModeProvider } from "@/components/inline-edit/edit-mode-context";
import { EditModeToggle } from "@/components/inline-edit/edit-mode-toggle";
import { UserbackProvider } from "@/components/userback-provider";
import { FeaturesProvider } from "@/hooks/use-features";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

import { PortalAbilityProvider } from "./ability-provider";
import { NotAMember } from "./not-a-member";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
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
  const { profileId, orgId, ability, features, role } = authContext;
  // `features` is already normalized to `Record<string, unknown> | null` by
  // requirePortalAuth (malformed jsonb → null). null collapses to {} here so
  // isFeatureEnabled defaults to allow on every flag — same outcome as a
  // legacy org with no toggles set, which is the right fail-mode for a UI gate.
  const rawFeatures = features ?? {};

  // Serialize rules for client (CASL ability instances aren't serializable)
  const abilityRules = ability.rules.map((r) => ({
    action: r.action as string,
    subject: r.subject as string,
    inverted: r.inverted ?? false,
  }));

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { role: true, name: true, email: true, isDeveloper: true },
  });

  const isAdmin = profile?.role === "admin" || profile?.role === "super_admin";

  // super_admin AND developer accounts always see every gated surface,
  // even when the org has toggles set to `false`. Mirrors AdminLayout's
  // `isSuperAdmin` (which folds in isDeveloper) so client-side <FeatureGate>
  // and server-side admin-nav filters stay consistent. Empty features map ↦
  // every isFeatureEnabled() check defaults to allow.
  const isPrivilegedViewer = role === "super_admin" || profile?.isDeveloper === true;
  const orgFeatures = isPrivilegedViewer ? {} : rawFeatures;

  return (
    <PortalAbilityProvider rules={abilityRules}>
      <FeaturesProvider value={orgFeatures}>
        <EditModeProvider>
          <div className="min-h-screen bg-base-200">
            {isAdmin && profile && (
              <UserbackProvider user={{ id: profileId, name: profile.name ?? "", email: profile.email ?? "" }} />
            )}
            {children}
            <EditModeToggle />
          </div>
        </EditModeProvider>
      </FeaturesProvider>
    </PortalAbilityProvider>
  );
}
