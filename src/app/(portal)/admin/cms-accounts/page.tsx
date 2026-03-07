import { eq } from "drizzle-orm";

import { requires } from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { requireAuth } from "@/lib/errors/helpers";

export default async function AdminCmsAccountsPage() {
  const user = await requireAuth();

  const currentProfile = await db.query.profiles.findFirst({
    where: eq(profiles.id, user.id),
    columns: { role: true },
  });

  requires(currentProfile?.role === "super_admin", "Super admin access required");

  return (
    <div className="container space-y-6 py-6">
      <div>
        <h1 className="font-bold text-2xl">Content</h1>
        <p className="text-base-content/60">
          Payload CMS has been removed. Member-facing and legal content is driven by in-app constants and can be managed
          in Storyblok when integrated.
        </p>
      </div>
    </div>
  );
}
