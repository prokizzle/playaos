"use server";

import { revalidatePath } from "next/cache";

import { CrowdedApiError } from "@playa-os/portal-data/crowded/errors";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  type BankingApplicationInput,
  type CrowdedStatus,
  connectExistingCrowded,
  getCrowdedStatus,
  submitBankingApplication,
} from "./crowded-data";

export type Result<T> = { success: true; data: T } | { success: false; error: string };
export type ActionResult = { success: true } | { success: false; error: string };

/** Every banking field except the optional second address line is required by Crowded. */
const REQUIRED_BANKING_FIELDS: ReadonlyArray<keyof BankingApplicationInput> = [
  "legalName",
  "ein",
  "addressLine1",
  "city",
  "state",
  "zip",
  "officerFirstName",
  "officerLastName",
  "officerEmail",
  "officerPhone",
  "officerDob",
  "officerAddressLine1",
  "officerCity",
  "officerState",
  "officerZip",
];

async function authorize(orgId: string): Promise<boolean> {
  const user = await requirePlatformUser();
  return Boolean(await requireOrgAccess(orgId, user.id));
}

export async function getCrowdedStatusAction(orgId: string): Promise<Result<CrowdedStatus>> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  return { success: true, data: await getCrowdedStatus(orgId) };
}

export async function connectExistingCrowdedAction(
  orgId: string,
  input: { crowdedOrgId: string; crowdedChapterId: string },
): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  try {
    const { chapterMatchesOrg } = await connectExistingCrowded(orgId, input.crowdedOrgId, input.crowdedChapterId);
    if (!chapterMatchesOrg) {
      return { success: false, error: "Chapter does not belong to the specified organization." };
    }
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true };
  } catch (err) {
    if (err instanceof CrowdedApiError && (err.status === 404 || err.status === 403)) {
      return { success: false, error: "Crowded account not found or not accessible with your API key." };
    }
    return { success: false, error: "Failed to connect Crowded account. Please try again." };
  }
}

export async function submitCrowdedApplicationAction(
  orgId: string,
  input: BankingApplicationInput,
): Promise<Result<{ crowdedOrgId: string; crowdedChapterId: string }>> {
  if (!(await authorize(orgId))) return { success: false, error: "not_authorized" };
  const missing = REQUIRED_BANKING_FIELDS.filter((key) => !input[key]?.trim());
  if (missing.length > 0) {
    return { success: false, error: "Please complete all required fields before submitting." };
  }
  try {
    const data = await submitBankingApplication(orgId, input);
    revalidatePath(`/orgs/${orgId}/integrations`);
    return { success: true, data };
  } catch (err) {
    const message =
      err instanceof CrowdedApiError
        ? `Crowded error: ${err.message}`
        : "Application submission failed. Please try again.";
    return { success: false, error: message };
  }
}
