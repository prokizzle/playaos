"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { promoteToActive as promoteCampProfiles } from "@playa-os/portal-data/members/accounts-promote-to-active";
import { invalidate } from "@playa-os/portal-infra/cache";

/** Approves the active-year application before the profile status changes, atomically. */
export async function promoteToActive(profileIds: string[]): Promise<{ promoted: number }> {
  const { orgId } = await requireAdminContext();
  const result = await promoteCampProfiles(orgId, profileIds);
  invalidate.adminProfiles();
  invalidate.adminAccounts();
  return result;
}
