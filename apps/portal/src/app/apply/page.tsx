import { cache } from "react";

import { headers } from "next/headers";

import { resolveOrgFromHost } from "@playa-os/portal-auth";
import { getOrProvisionCampKey } from "@playa-os/portal-data/embed/keys";
import type { Metadata } from "next";

import { PortalApplicationForm } from "./portal-application-form";

const getOrgForHost = cache((host: string) => resolveOrgFromHost(host));

export async function generateMetadata(): Promise<Metadata> {
  const headerStore = await headers();
  const org = await getOrgForHost(headerStore.get("x-org-host") ?? headerStore.get("host") ?? "");
  const name = org?.name ?? "Camp";

  return {
    title: `Apply to join ${name}`,
    description: `Submit your application to join ${name}.`,
  };
}

export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const headerStore = await headers();
  const org = await getOrgForHost(headerStore.get("x-org-host") ?? headerStore.get("host") ?? "");
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";
  const orgId = org?.id ?? "";
  const campKey = orgId ? await getOrProvisionCampKey(orgId) : null;

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-8 text-center">
        <h1 className="font-bold text-3xl">Apply to join {org?.name ?? "our camp"}</h1>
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
