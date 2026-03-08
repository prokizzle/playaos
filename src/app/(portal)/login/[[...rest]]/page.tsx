import { headers } from "next/headers";

import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";
import { getAuthSignInSettings } from "@/lib/settings/auth-sign-in";

import { PortalLoginForm } from "../portal-login-form";

export default async function PortalLoginPage() {
  const headersList = await headers();
  const host = headersList.get("x-org-host") ?? "";

  // Strip port, then extract slug (first segment before the first dot)
  const hostname = host.split(":")[0];
  const slug = hostname.split(".")[0];

  if (!slug) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="card w-full max-w-md bg-base-100 shadow-xl">
          <div className="card-body text-center">
            <h1 className="font-bold text-2xl">Camp not found</h1>
            <p className="text-base-content/60">Unable to determine which camp you are trying to access.</p>
          </div>
        </div>
      </div>
    );
  }

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.slug, slug),
    columns: { id: true, slug: true, name: true },
  });

  if (!org) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="card w-full max-w-md bg-base-100 shadow-xl">
          <div className="card-body text-center">
            <h1 className="font-bold text-2xl">Camp not found</h1>
            <p className="text-base-content/60">
              No camp was found for <strong>{slug}</strong>. Please check the URL and try again.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const authSettings = await getAuthSignInSettings();

  return (
    <div className="flex min-h-screen items-center justify-center">
      <PortalLoginForm orgName={org.name} authSettings={authSettings} />
    </div>
  );
}
