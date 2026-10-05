import { headers } from "next/headers";

import { getOrProvisionCampKey } from "@playa-os/portal-data/embed/keys";
import { SUPABASE_REQUEST_TIMEOUT_MS, withTimeout } from "@playa-os/shared/supabase-timeout";
import type { Metadata } from "next";

import { getOrgForHost } from "@/lib/org-for-host";

import { PortalApplicationForm } from "./portal-application-form";

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();
  try {
    const org = await getOrgForHost(headerStore.get("x-org-host") ?? headerStore.get("host") ?? "");
    const name = org?.name ?? "Camp";

    return {
      title: `Apply to join ${name}`,
      description: `Submit your application to join ${name}.`,
    };
  } catch {
    // Pooler stall — fall back to neutral metadata so the page body can render
    // its retry error instead of the request 500ing on the metadata path.
    return {
      title: "Apply to join",
      description: "Submit your application to join.",
    };
  }
}

export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const headerStore = await headers();
  const host = headerStore.get("x-org-host") ?? headerStore.get("host") ?? "";

  let orgId = "";
  let orgName = "";
  let campKey: string | null = null;
  try {
    const org = await getOrgForHost(host);
    orgId = org?.id ?? "";
    orgName = org?.name ?? "";
    campKey = orgId ? await withTimeout(getOrProvisionCampKey(orgId), SUPABASE_REQUEST_TIMEOUT_MS) : null;
  } catch {
    // Pooler stall — fall through to the retry error below (orgId/campKey stay unset).
  }

  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";

  return (
    <main className="portal-apply-page mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="portal-apply-heading mb-7">
        <h1 className="font-bold">Apply to join {orgName || "our camp"}</h1>
        <p className="mt-2 text-base-content/70">Tell us about yourself and why you would like to join us.</p>
      </div>
      {apiUrl && campKey && orgId ? (
        <PortalApplicationForm
          apiUrl={apiUrl}
          campKey={campKey}
          orgId={orgId}
          referralCode={(await searchParams).ref ?? ""}
        />
      ) : (
        <div className="alert alert-error" role="alert">
          Applications are temporarily unavailable. Please try again later.
        </div>
      )}
    </main>
  );
}
