/**
 * Lock the profiles a profile delete will write, in id order (playa-0i3qp.11.2.33 PR3a review;
 * context/knowledge/patterns/event-row-lock-order.md).
 *
 * Deleting a profile updates every profile it referred: `profiles_referred_by_user_id_fkey` is
 * ON DELETE SET NULL, and it is the only profile-to-profile foreign key. The cascade reaches those
 * referees late, after the deleted profile. A writer that locks profiles in id order (an application
 * transition locks the applicant, the actor and the interviewer) can hold a referee and wait for the
 * deleted profile, so a delete that held the profile and then cascaded to the referee closed a cycle
 * (40P01).
 *
 * This takes the targets FOR UPDATE and their referees FOR NO KEY UPDATE, all in id order. The SET
 * NULL changes only `referred_by_user_id`, which no unique key covers, so NO KEY UPDATE is enough
 * for it. Each run of consecutive ids with the same mode is one statement.
 *
 * The referees are read before the locks. Once the targets are held, a new referral to one of them
 * blocks on its KEY SHARE, so the set can only have grown in that gap. The set is re-read under the
 * locks. If it grew, the delete fails with `ConflictError` and is not retried; a referee locked out of order would
 * reopen the cycle.
 *
 * `alsoLock` adds profiles the same write changes without deleting (a merge's survivor, whose
 * rows are re-pointed) in the same id-ordered pass, so nothing is locked first. They take FOR NO KEY
 * UPDATE unless `alsoLockMode` is "update": a caller that may change one of their unique-key columns
 * (a merge moving `supabase_user_id` to the survivor) needs the stronger lock up front, or the
 * update would upgrade it later and wait behind KEY SHARE holders.
 *
 * Returns the targets that exist in the org, as a `ProfileIdSet` that answers for either case
 * (playa-0i3qp.11.2.55). The caller decides what a missing one means.
 */

import type { Tx } from "@playa-os/db";
import { profiles } from "@playa-os/db/schema";
import { ConflictError } from "@playa-os/portal-infra/errors/errors";
import { and, asc, eq, inArray } from "drizzle-orm";

import { ProfileIdSet } from "../shared/profile-id-set";

type ProfileDeleteLockTx = Pick<Tx, "select">;

type LockMode = "update" | "no key update";

export const PROFILE_DELETE_CONFLICT = "A member was referred by this profile while it was being deleted; try again";

async function refereeIds(tx: ProfileDeleteLockTx, orgId: string, targets: readonly string[]): Promise<string[]> {
  const rows = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.referredByUserId, [...targets])));
  return rows.map((row) => row.id);
}

/** Consecutive runs of ids that share a lock mode, in id order. */
function lockRuns(ids: readonly string[], modeOf: (id: string) => LockMode): { mode: LockMode; ids: string[] }[] {
  const runs: { mode: LockMode; ids: string[] }[] = [];
  for (const id of ids) {
    const mode = modeOf(id);
    const last = runs.at(-1);
    if (last?.mode === mode) last.ids.push(id);
    else runs.push({ mode, ids: [id] });
  }
  return runs;
}

export async function lockProfilesForDelete(
  tx: ProfileDeleteLockTx,
  orgId: string,
  targetIds: readonly string[],
  options: { alsoLock?: readonly string[]; alsoLockMode?: LockMode } = {},
): Promise<ProfileIdSet> {
  const targets = new Set(targetIds.map((id) => id.toLowerCase()));
  if (targets.size === 0) return new ProfileIdSet();
  const also = new Set((options.alsoLock ?? []).map((id) => id.toLowerCase()).filter((id) => !targets.has(id)));
  const alsoMode = options.alsoLockMode ?? "no key update";

  const before = new Set((await refereeIds(tx, orgId, [...targets])).filter((id) => !targets.has(id)));
  // Lowercase uuid text sorts in the same order as Postgres' uuid comparison.
  const ordered = [...new Set([...targets, ...before, ...also])].sort();

  const locked = new ProfileIdSet();
  const modeOf = (id: string): LockMode => (targets.has(id) ? "update" : also.has(id) ? alsoMode : "no key update");
  for (const run of lockRuns(ordered, modeOf)) {
    const rows = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, run.ids)))
      .orderBy(asc(profiles.id))
      .for(run.mode);
    for (const row of rows) if (targets.has(row.id)) locked.add(row.id);
  }

  const after = await refereeIds(tx, orgId, [...targets]);
  if (after.some((id) => !targets.has(id) && !before.has(id))) throw new ConflictError(PROFILE_DELETE_CONFLICT);

  return locked;
}
