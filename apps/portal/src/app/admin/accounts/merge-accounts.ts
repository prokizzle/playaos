"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { mergeCampProfiles } from "@playa-os/portal-data/members/accounts-merge";
import { invalidate } from "@playa-os/portal-infra/cache";

export interface MergeResult {
  authTransferred: boolean;
  primaryProfileId: string;
  mergedProfileEmail: string | null;
}

/** The portal and REST API use the same transaction and global-identity protections. */
export async function mergeAccounts(primaryProfileId: string, duplicateProfileId: string): Promise<MergeResult> {
  const { orgId, profileId } = await requireAdminContext();
  const result = await mergeCampProfiles(orgId, profileId, primaryProfileId, duplicateProfileId);
  invalidate.adminProfiles();
  invalidate.adminAccounts();
  return result;
}
