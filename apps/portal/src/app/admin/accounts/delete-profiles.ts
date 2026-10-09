"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { deleteProfiles as deleteOrphanProfiles } from "@playa-os/portal-data/members/accounts-delete-profiles";
import { invalidate } from "@playa-os/portal-infra/cache";

/** Shares the API's locked orphan eligibility and dependent-history protection. */
export async function deleteProfiles(profileIds: string[]): Promise<{ deleted: number }> {
  const { orgId } = await requireAdminContext();
  const result = await deleteOrphanProfiles(orgId, profileIds);
  invalidate.adminProfiles();
  invalidate.adminAccounts();
  return result;
}
