import type { Tx } from "@playa-os/db";
import { profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

/** Anything that can run a drizzle select inside a transaction (a `Tx`, or a nested savepoint). */
type ProfileLockTx = Pick<Tx, "select">;

/**
 * Lock a member's profile row before the shelter rows, for shelter fee work (transfer, amperage
 * edit). Taken FOR NO KEY UPDATE, not FOR UPDATE: it still serializes with other writers that lock
 * the profile, but it lets a concurrent fee INSERT that references this profile take the
 * FOR KEY SHARE its foreign-key check needs. With FOR UPDATE, a writer that already holds a shelter
 * and inserts this member's add-on fee (`updateOwnedShelter` billing a separate payer) waits on the
 * profile while this caller waits on the shelter, and Postgres aborts one of them (40P01).
 *
 * Keyed on the primary key, so at most one row. Returns the locked id, or undefined when the
 * profile is not in the org.
 */
export async function lockShelterFeeProfile(
  tx: ProfileLockTx,
  orgId: string,
  profileId: string,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)))
    .for("no key update");
  return row?.id;
}
