import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { resolveOrgFromHost } from "@playa-os/portal-auth";
import { previewShelterJoin, ShelterSocialError } from "@playa-os/portal-data/shelters/social";

import { decideRequest } from "./actions";
import { ConfirmButtons } from "./confirm-buttons";

export default async function ShelterConfirmPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const requestHeaders = await headers();
  const org = await resolveOrgFromHost(requestHeaders.get("x-org-host") ?? requestHeaders.get("host") ?? "");
  if (!org) notFound();
  const details = await previewShelterJoin({ orgId: org.id, token }).catch((error: unknown) => {
    if (error instanceof ShelterSocialError) notFound();
    throw error;
  });
  return (
    <main className="mx-auto max-w-md space-y-6 p-6">
      <h1 className="font-semibold text-2xl">Shelter request</h1>
      <p>
        <strong>{details.requesterName ?? "A member"}</strong> wants to join{" "}
        <strong>{details.shelterName ?? "your shelter"}</strong>.
      </p>
      {details.status === "confirmed" ? (
        <p>This request has already been confirmed.</p>
      ) : (
        <ConfirmButtons token={token} decide={decideRequest} />
      )}
    </main>
  );
}
