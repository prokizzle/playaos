import { headers } from "next/headers";

import { and, eq } from "drizzle-orm";

import { UserbackProvider } from "@/components/userback-provider";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  // Storyblok Visual Editor preview: skip auth (third-party cookies blocked in iframe)
  const headerList = await headers();
  if (headerList.get("x-storyblok-preview") === "1") {
    return <div className="min-h-screen bg-base-200">{children}</div>;
  }

  const { profileId, orgId } = await requireOrgContext();

  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { role: true, name: true, email: true },
  });

  const isAdmin = profile?.role === "admin" || profile?.role === "super_admin";

  return (
    <div className="min-h-screen bg-base-200">
      {isAdmin && profile && (
        <UserbackProvider user={{ id: profileId, name: profile.name ?? "", email: profile.email ?? "" }} />
      )}
      {children}
    </div>
  );
}
