import { headers } from "next/headers";

import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";
import { getAuthSignInSettings } from "@/lib/settings/auth-sign-in";

import { PlatformLoginForm } from "../platform-login-form";
import { PortalLoginForm } from "../portal-login-form";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

export default async function LoginPage() {
  const hdrs = await headers();
  const host = hdrs.get("x-org-host") ?? "";
  const rawHost = (hdrs.get("host") ?? "").split(":")[0];

  const isPlatform =
    rawHost === `app.${BASE_DOMAIN}` ||
    rawHost === BASE_DOMAIN ||
    rawHost === `www.${BASE_DOMAIN}` ||
    rawHost === "localhost" ||
    rawHost === `local.${BASE_DOMAIN}`;

  // Platform console login
  if (isPlatform || !host) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-base-200">
        <PlatformLoginForm />
      </div>
    );
  }

  // Portal login — resolve org from subdomain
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
    <div className="flex min-h-screen items-center justify-center bg-base-200">
      <PortalLoginForm orgName={org.name} authSettings={authSettings} />
    </div>
  );
}
