"use server";

import { eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { getCrowdedClient } from "@/lib/crowded/client";
import { CrowdedApiError } from "@/lib/crowded/errors";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

type Result<T = void> = { success: true; data?: T } | { success: false; error: string };

export async function connectExistingCrowdedAccount({
  crowdedOrgId,
  crowdedChapterId,
}: {
  crowdedOrgId: string;
  crowdedChapterId: string;
}): Promise<Result> {
  const { orgId } = await requireOrgContext();
  const client = getCrowdedClient();

  try {
    const [crowdedOrg, crowdedChapter] = await Promise.all([
      client.getOrg(crowdedOrgId),
      client.getChapter(crowdedChapterId),
    ]);

    if (crowdedChapter.organizationId !== crowdedOrg.id) {
      return { success: false, error: "Chapter does not belong to the specified organization." };
    }

    const status = crowdedChapter.status === "active" ? "active" : "pending_application";

    await db
      .update(organizations)
      .set({
        crowdedOrgId,
        crowdedChapterId,
        financialProvider: "crowded",
        crowdedStatus: status,
      })
      .where(eq(organizations.id, orgId));

    return { success: true };
  } catch (err) {
    if (err instanceof CrowdedApiError && (err.status === 404 || err.status === 403)) {
      return { success: false, error: "Crowded account not found or not accessible with your API key." };
    }
    logError(err, { action: "crowded.connect_existing", extra: { orgId } });
    return { success: false, error: "Failed to connect Crowded account. Please try again." };
  }
}

interface BankingApplicationInput {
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
  input: BankingApplicationInput,
): Promise<Result<{ crowdedOrgId: string; crowdedChapterId: string }>> {
  const { orgId } = await requireOrgContext();
  const client = getCrowdedClient();

  try {
    const crowdedOrg = await client.createOrg({
      name: input.legalName,
      ein: input.ein,
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      city: input.city,
      state: input.state,
      zip: input.zip,
    });

    await db
      .update(organizations)
      .set({ crowdedOrgId: crowdedOrg.id, financialProvider: "crowded" })
      .where(eq(organizations.id, orgId));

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

    await db
      .update(organizations)
      .set({ crowdedChapterId: crowdedChapter.id, crowdedStatus: "pending_application" })
      .where(eq(organizations.id, orgId));

    return { success: true, data: { crowdedOrgId: crowdedOrg.id, crowdedChapterId: crowdedChapter.id } };
  } catch (err) {
    logError(err, { action: "crowded.submit_banking_application", extra: { orgId } });
    const message =
      err instanceof CrowdedApiError
        ? `Crowded error: ${err.message}`
        : "Application submission failed. Please try again from Settings → Financial.";
    return { success: false, error: message };
  }
}
