import type { Tx } from "@playa-os/db";
import { profiles, shelterPayerRequests, shelters } from "@playa-os/db/schema";
import { and, asc, eq, inArray } from "drizzle-orm";

import { ProfileIdSet } from "../shared/profile-id-set";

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
 * Keyed on the primary key, so at most one row. Returns the locked id (lowercase, as Postgres prints
 * it), or undefined when the profile is not in the org.
 */
export async function lockShelterFeeProfile(
  tx: ProfileLockTx,
  orgId: string,
  profileId: string,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.id, profileId.toLowerCase())))
    .for("no key update");
  return row?.id;
}

/**
 * Lock every profile a shelter write will reference, in id order, before the shelter, request or
 * event rows (context/knowledge/patterns/event-row-lock-order.md). The assignment, request and fee
 * inserts take these profiles FOR KEY SHARE through their foreign keys, late. A registration holds
 * its member's profile FOR UPDATE and then waits for the event, so a writer that held the event and
 * only reached the profile at its insert could deadlock with it (40P01).
 *
 * FOR NO KEY UPDATE, as in `lockShelterFeeProfile`: it conflicts with the registration's FOR UPDATE
 * and with another shelter writer's lock, so both serialize in id order, but it does not block
 * another writer's foreign-key FOR KEY SHARE.
 *
 * `forUpdate` names profiles the transaction will later pass to `writeParticipation`, which locks
 * its member FOR UPDATE. Postgres row locks are not upgraded for free: holding NO KEY UPDATE and
 * then asking FOR UPDATE waits on any other KEY SHARE holder, such as an admin edit that sets this
 * member as a referrer while it waits on a profile this pass already locked (40P01). Those ids are
 * taken FOR UPDATE here, in the same id order, so the writer's lock is one already held.
 *
 * Returns the ids that exist in the org, as a `ProfileIdSet` that answers for either case. The
 * caller decides what a missing one means.
 */
export async function lockShelterProfiles(
  tx: ProfileLockTx,
  orgId: string,
  profileIds: readonly string[],
  options: { forUpdate?: readonly string[] } = {},
): Promise<ProfileIdSet> {
  const ids = [...new ProfileIdSet(profileIds)];
  if (ids.length === 0) return new ProfileIdSet();
  const forUpdate = new ProfileIdSet(options.forUpdate ?? []);
  if (ids.some((id) => forUpdate.has(id))) return lockProfilesByMode(tx, orgId, ids, forUpdate);
  const rows = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, ids)))
    .orderBy(asc(profiles.id))
    .for("no key update");
  return new ProfileIdSet(rows.map((row) => row.id));
}

/**
 * One row at a time in ascending id order, each in its own mode: one query cannot mix lock modes.
 * Lowercase hex sorts as Postgres orders uuids, so this is the order the single query takes.
 */
async function lockProfilesByMode(
  tx: ProfileLockTx,
  orgId: string,
  ids: readonly string[],
  forUpdate: ProfileIdSet,
): Promise<ProfileIdSet> {
  const locked = new ProfileIdSet();
  for (const id of [...ids].sort()) {
    const [row] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), eq(profiles.id, id)))
      .for(forUpdate.has(id) ? "update" : "no key update");
    if (row) locked.add(row.id);
  }
  return locked;
}

/** The shelter's separate RV dues payer, read without a lock: the caller locks that profile next. */
export async function shelterRvPayer(tx: ProfileLockTx, orgId: string, id: string): Promise<string | null> {
  const [row] = await tx
    .select({ payer: shelters.rvDuesPayerUserId })
    .from(shelters)
    .where(and(eq(shelters.id, id), eq(shelters.orgId, orgId)))
    .limit(1);
  return row?.payer ?? null;
}

/** The requesters behind `requestIds`, read without a lock: the caller locks their profiles next. */
export async function payerRequestRequesterIds(
  tx: ProfileLockTx,
  orgId: string,
  payerId: string,
  requestIds: string[],
): Promise<string[]> {
  if (requestIds.length === 0) return [];
  const rows = await tx
    .select({ requesterId: shelterPayerRequests.requesterId })
    .from(shelterPayerRequests)
    .where(
      and(
        eq(shelterPayerRequests.orgId, orgId),
        eq(shelterPayerRequests.payerId, payerId),
        inArray(shelterPayerRequests.id, requestIds),
      ),
    );
  return [...new Set(rows.map((row) => row.requesterId))];
}
