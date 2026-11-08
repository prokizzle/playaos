import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import { lockOrgKeyShare } from "../participation/org-lock";
import { upsertCampYear } from "../queries/camp-years";

/**
 * The legacy admin full edit's write (`updateProfileFull`): the profile and that year's
 * member_camp_years row in one transaction, so a failure after the first write never leaves half
 * the edit persisted.
 */
export async function writeAdminFullProfile(input: {
  orgId: string;
  profileId: string;
  year: number;
  profile: Partial<typeof profiles.$inferInsert>;
  campYear: Record<string, unknown>;
}): Promise<void> {
  const { orgId, profileId, year } = input;
  await dbAdmin.transaction(async (tx) => {
    // The org before the profile: the member_camp_years insert takes it through its foreign key, and
    // an admin member edit holding the org FOR UPDATE waits for this profile.
    await lockOrgKeyShare(tx, orgId);
    await tx
      .update(profiles)
      .set(input.profile)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    await upsertCampYear(profileId, year, orgId, input.campYear, tx);
  });
}
