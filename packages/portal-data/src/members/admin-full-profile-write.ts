import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { lockOrgKeyShare } from "../participation/org-lock";
import { type ParticipationPatch, type ParticipationScope, writeParticipation } from "../participation/write";

/**
 * The edited profile FOR UPDATE and the referrer it sets FOR KEY SHARE, in ascending id order,
 * before the UPDATE (event-row-lock-order, step 2; #2352 review). Without it, the UPDATE takes the
 * profile NO KEY UPDATE and its referrer foreign-key check KEY SHARE, and `writeParticipation` then
 * upgrades the profile to FOR UPDATE. Two edits setting A's referrer to B and B's to A each held
 * KEY SHARE on the other's profile, so both upgrades waited: a deadlock. Taken up front in one
 * order, every later lock is one this transaction already holds.
 */
async function lockEditProfiles(tx: Tx, orgId: string, profileId: string, referrerId: string | null | undefined) {
  const locks: { id: string; mode: "update" | "key share" }[] = [{ id: profileId, mode: "update" }];
  if (referrerId && referrerId !== profileId) locks.push({ id: referrerId, mode: "key share" });
  for (const lock of [...locks].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), eq(profiles.id, lock.id)))
      .for(lock.mode);
  }
}

/**
 * The admin full edit's write (`updateProfileFull`): the profile and the member's participation in
 * the scope the page rendered (ADR-132, playa-0i3qp.11.2.20), in one transaction, so a failure
 * after the first write never leaves half the edit persisted.
 *
 * An event writes that event's participation and never creates one: a member with none is
 * NotFoundError, thrown inside the transaction so the profile update rolls back too. The annual
 * path writes the rendered year's `member_camp_years` row.
 */
export async function writeAdminFullProfile(input: {
  orgId: string;
  profileId: string;
  scope: ParticipationScope;
  profile: Partial<typeof profiles.$inferInsert>;
  participation: ParticipationPatch;
}): Promise<void> {
  const { orgId, profileId, scope } = input;
  await dbAdmin.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Tx;
    // The org before the profile: the participation writer's inserts take it through their foreign
    // keys, and an admin member edit holding the org FOR UPDATE waits for this profile.
    await lockOrgKeyShare(tx, orgId);
    await lockEditProfiles(tx, orgId, profileId, input.profile.referredByUserId);
    await tx
      .update(profiles)
      .set(input.profile)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    const result = await writeParticipation(tx, { orgId, profileId, scope }, input.participation, { create: false });
    if ("eventId" in scope && result.event.status !== "written") {
      throw new NotFoundError("Event participation", profileId);
    }
  });
}
