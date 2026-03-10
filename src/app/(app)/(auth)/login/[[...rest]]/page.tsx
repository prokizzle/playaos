import { cache } from "react";

import { headers } from "next/headers";

import type { Metadata } from "next";

import { type ResolvedOrg, resolveOrgFromHost } from "@/lib/org-context";

import { PlatformLoginForm } from "../platform-login-form";
import { PortalLoginForm } from "../portal-login-form";

const getLoginOrg = cache(async (): Promise<ResolvedOrg | null> => {
  const hdrs = await headers();
  const host = hdrs.get("x-org-host") ?? hdrs.get("host") ?? "";
  try {
    return await resolveOrgFromHost(host);
  } catch {
    return null;
  }
});

export async function generateMetadata(): Promise<Metadata> {
  const org = await getLoginOrg();
  return { title: org ? `Sign in | ${org.name}` : "Sign in | PlayaOS" };
}

export default async function LoginPage() {
  const org = await getLoginOrg();

  if (!org) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-base-200">
        <PlatformLoginForm />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-base-200">
      <PortalLoginForm orgName={org.name} />
    </div>
  );
}
