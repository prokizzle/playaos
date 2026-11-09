/**
 * Lock an applicant's profile and the profile that referred them, in id order, before the event
 * (playa-0i3qp.11.2.39 PR3b-B review; context/knowledge/patterns/event-row-lock-order.md).
 *
 * An application create sets `applications.referred_by_user_id`, and its foreign-key check takes
 * the referrer's profile FOR KEY SHARE. Reached late, after the event FOR SHARE, that waits on a
 * registration that holds the referrer FOR UPDATE and is waiting for the same event, which can
 * close a cycle with an archive (40P01). Taking the referrer here, with the applicant, keeps every
 * profile before the event.
 *
 * The applicant takes FOR UPDATE (its status and name are written); the referrer FOR NO KEY UPDATE,
 * which still blocks a registration's FOR UPDATE but no foreign-key KEY SHARE. A new applicant has
 * no row yet, so only the referrer is locked. The caller takes org KEY SHARE first and resolves the
 * referrer before calling, then re-checks it under the lock.
 */

import type { Tx } from "@playa-os/db";
import { profiles } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

type LockTx = Pick<Tx, "select">;

/** The referral code named a different profile under the lock than before it. */
export const REFERRAL_CHANGED = "The referral code changed while you were submitting; try again";

export interface LockedApplicant {
  role: string | null;
  status: string | null;
}

export async function lockApplicantAndReferrer(
  tx: LockTx,
  orgId: string,
  applicantId: string | null | undefined,
  referrerId: string | null | undefined,
): Promise<{ applicant: LockedApplicant | null; referrerLocked: boolean }> {
  const applicant = applicantId?.toLowerCase();
  const referrer = referrerId?.toLowerCase();
  // Lowercase uuid text sorts in the same order as Postgres' uuid comparison.
  const ordered = [...new Set([applicant, referrer].filter((id): id is string => Boolean(id)))].sort();

  let lockedApplicant: LockedApplicant | null = null;
  let referrerLocked = false;
  for (const id of ordered) {
    const [row] = await tx
      .select({ role: profiles.role, status: profiles.status })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), eq(profiles.id, id)))
      .for(id === applicant ? "update" : "no key update");
    if (id === applicant) lockedApplicant = row ?? null;
    if (id === referrer) referrerLocked = row !== undefined;
  }
  return { applicant: lockedApplicant, referrerLocked };
}
