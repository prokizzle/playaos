import type { Tx } from "@playa-os/db";
import { profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

/**
 * The edited profile FOR UPDATE and the referrer it sets FOR KEY SHARE, in ascending id order,
 * before the UPDATE (event-row-lock-order, step 2; #2352 and #2366 review). Without it, the UPDATE
 * takes the profile NO KEY UPDATE and its referrer foreign-key check KEY SHARE, and
 * `writeParticipation` then upgrades the profile to FOR UPDATE. Two edits setting A's referrer to B
 * and B's to A each held KEY SHARE on the other's profile, so both upgrades waited: a deadlock.
 * Taken up front in one order, every later lock is one this transaction already holds.
 *
 * Shared by the admin full edit and the member's own profile save. Returns whether the edited
 * profile exists in the org, so a caller can refuse a missing one.
 */
export async function lockEditProfiles(
  tx: Tx,
  orgId: string,
  profileId: string,
  referrerId: string | null | undefined,
): Promise<boolean> {
  // Postgres compares uuids by value, but the API accepts either case. Order (and the self check)
  // on the lowercase form, so `B…` and `b…` sort alike and two edits always lock in one order.
  const self = profileId.toLowerCase();
  const referrer = referrerId?.toLowerCase();
  const locks: { id: string; mode: "update" | "key share" }[] = [{ id: self, mode: "update" }];
  if (referrer && referrer !== self) locks.push({ id: referrer, mode: "key share" });
  let found = false;
  for (const lock of [...locks].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const rows = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), eq(profiles.id, lock.id)))
      .for(lock.mode);
    if (lock.id === self) found = rows.length > 0;
  }
  return found;
}
