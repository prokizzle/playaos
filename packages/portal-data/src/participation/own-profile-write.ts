import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, organizations, profiles } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { lockEditProfiles } from "./profile-edit-locks";
import { type ParticipationPatch, type ParticipationScope, writeParticipation } from "./write";

export const NOT_REGISTERED_MESSAGE = "You aren't registered for this event";

export interface OwnProfileWriteResult {
  /** The participation values this save replaced, in annual field names (read under the writer's locks). */
  preEdit: Record<string, unknown> | undefined;
  /** The patch keys that were written (present and not `undefined`). */
  writtenKeys: (keyof ParticipationPatch)[];
}

/**
 * A member's own profile save for one resolved scope (ADR-132), shared by the portal profile page
 * and `PATCH /api/v1/members/me/profile`. The caller has already resolved and authorized the scope;
 * this writes the profile row and the scope's participation in ONE transaction, so a failed half
 * rolls the other back. An archived event is refused by `writeParticipation`'s
 * `assertEventWritable` (EventReadOnlyError), inside the transaction.
 *
 * Lock order (shared with registration, organizer decisions and admin member edits):
 * organizations FOR KEY SHARE, then the member's profiles row FOR UPDATE and any referrer the save
 * sets FOR KEY SHARE, in id order, before the UPDATE, then
 * `writeParticipation`'s member-year lock and participation rows, then its inline seat release.
 * The org key share comes first because the participation writer's inserts take KEY SHARE on the
 * org through their foreign keys, and organizer decisions hold the org row FOR UPDATE before they
 * wait for the member's profile. Seat release stays inline (no `deferSeatRelease`): no
 * foreign-key-checked write follows the participation write.
 *
 * The save never creates a participation (`create: false`). On the event path a member with no
 * participation, or one whose status members can't see (an admin declined it after render), is a
 * ValidationError thrown inside the transaction, so the profile update rolls back too. The annual
 * path writes the rendered year's row.
 */
export async function writeOwnProfile(
  actor: { orgId: string; profileId: string },
  scope: ParticipationScope,
  profileUpdate: Partial<typeof profiles.$inferInsert>,
  patch: ParticipationPatch,
): Promise<OwnProfileWriteResult> {
  const { orgId, profileId } = actor;
  const writtenKeys = (Object.keys(patch) as (keyof ParticipationPatch)[]).filter((key) => patch[key] !== undefined);

  const preEdit = await dbAdmin.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Tx;
    await lockOrganization(tx, orgId);

    await lockOwnProfile(tx, actor, profileUpdate);

    const result = await writeParticipation(tx, { orgId, profileId, scope }, patch, {
      create: false,
      capturePreEdit: true,
    });
    if ("eventId" in scope) {
      const registered =
        result.event.status === "written" && (await isVisibleParticipation(tx, orgId, result.event.participationId));
      if (!registered) throw new ValidationError(NOT_REGISTERED_MESSAGE);
    }
    return result.preEdit;
  });

  return { preEdit, writtenKeys };
}

/**
 * Lock the member's profile FOR UPDATE and any referrer the save sets FOR KEY SHARE, in id order
 * (`lockEditProfiles`), then apply the profile values. Locking first keeps two saves that set each
 * other as referrer from deadlocking when `writeParticipation` re-locks the profile. A profile
 * outside the org is NotFoundError.
 */
async function lockOwnProfile(
  tx: Tx,
  { orgId, profileId }: { orgId: string; profileId: string },
  profileUpdate: Partial<typeof profiles.$inferInsert>,
): Promise<void> {
  const found = await lockEditProfiles(tx, orgId, profileId, profileUpdate.referredByUserId);
  if (!found) throw new NotFoundError("Profile", profileId);
  // drizzle refuses `.set({})`, so a participation-only save stops at the lock.
  if (!Object.values(profileUpdate).some((value) => value !== undefined)) return;
  await tx
    .update(profiles)
    .set(profileUpdate)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
}

async function lockOrganization(tx: Tx, orgId: string): Promise<void> {
  const [org] = await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .for("key share");
  if (!org) throw new NotFoundError("Organization", orgId);
}

/**
 * Read AFTER the write, as in `member-groups-edit.ts`: `writeParticipation` already holds this
 * row's lock, and locking it first would take the participation lock ahead of the member-year
 * lock and break the shared order.
 */
export async function isVisibleParticipation(tx: Tx, orgId: string, participationId: string): Promise<boolean> {
  const [row] = await tx
    .select({ status: eventParticipations.status })
    .from(eventParticipations)
    .where(and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.id, participationId)))
    .limit(1);
  return row !== undefined && (MEMBER_VISIBLE_PARTICIPATION_STATUSES as readonly string[]).includes(row.status);
}
