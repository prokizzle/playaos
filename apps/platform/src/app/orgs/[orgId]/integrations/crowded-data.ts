import "server-only";

import { dbAdmin, organizations } from "@playa-os/db";
import { getCrowdedClient } from "@playa-os/portal-data/crowded/client";
import { eq } from "drizzle-orm";

export interface CrowdedStatus {
  crowdedOrgId: string | null;
  crowdedChapterId: string | null;
  financialProvider: string | null;
  crowdedStatus: string | null;
}

export async function getCrowdedStatus(orgId: string): Promise<CrowdedStatus> {
  const org = await dbAdmin.query.organizations.findFirst({
    columns: { crowdedOrgId: true, crowdedChapterId: true, financialProvider: true, crowdedStatus: true },
    where: eq(organizations.id, orgId),
  });
  return {
    crowdedOrgId: org?.crowdedOrgId ?? null,
    crowdedChapterId: org?.crowdedChapterId ?? null,
    financialProvider: org?.financialProvider ?? null,
    crowdedStatus: org?.crowdedStatus ?? null,
  };
}

/** Verifies the chapter belongs to the org via the Crowded client, then links the org row. */
export async function connectExistingCrowded(
  orgId: string,
  crowdedOrgId: string,
  crowdedChapterId: string,
): Promise<{ chapterMatchesOrg: boolean }> {
  const client = getCrowdedClient();
  const [crowdedOrg, crowdedChapter] = await Promise.all([
    client.getOrg(crowdedOrgId),
    client.getChapter(crowdedChapterId),
  ]);
  if (crowdedChapter.organizationId !== crowdedOrg.id) return { chapterMatchesOrg: false };
  const status = crowdedChapter.status === "active" ? "active" : "pending_application";
  await dbAdmin
    .update(organizations)
    .set({ crowdedOrgId, crowdedChapterId, financialProvider: "crowded", crowdedStatus: status })
    .where(eq(organizations.id, orgId));
  return { chapterMatchesOrg: true };
}

export interface BankingApplicationInput {
  legalName: string;
  ein: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  zip: string;
  officerFirstName: string;
  officerLastName: string;
  officerEmail: string;
  officerPhone: string;
  officerDob: string;
  officerAddressLine1: string;
  officerCity: string;
  officerState: string;
  officerZip: string;
}

export async function submitBankingApplication(
  orgId: string,
  input: BankingApplicationInput,
): Promise<{ crowdedOrgId: string; crowdedChapterId: string }> {
  const client = getCrowdedClient();
  const crowdedOrg = await client.createOrg({
    name: input.legalName,
    ein: input.ein,
    addressLine1: input.addressLine1,
    addressLine2: input.addressLine2,
    city: input.city,
    state: input.state,
    zip: input.zip,
  });
  const crowdedChapter = await client.createChapter({
    organizationId: crowdedOrg.id,
    name: input.legalName,
    officerFirstName: input.officerFirstName,
    officerLastName: input.officerLastName,
    officerEmail: input.officerEmail,
    officerPhone: input.officerPhone,
    officerDob: input.officerDob,
    officerAddressLine1: input.officerAddressLine1,
    officerCity: input.officerCity,
    officerState: input.officerState,
    officerZip: input.officerZip,
  });
  await client.submitApplication(crowdedChapter.id);
  await dbAdmin
    .update(organizations)
    .set({
      crowdedOrgId: crowdedOrg.id,
      crowdedChapterId: crowdedChapter.id,
      financialProvider: "crowded",
      crowdedStatus: "pending_application",
    })
    .where(eq(organizations.id, orgId));
  return { crowdedOrgId: crowdedOrg.id, crowdedChapterId: crowdedChapter.id };
}
