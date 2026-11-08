import "server-only";

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, organizations, profiles } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { type ParticipationPatch, writeParticipation } from "@playa-os/portal-data/participation/write";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { participationScopeOf } from "./participation-scope";
import type { RenderableEventScope } from "./request-event-scope";

export const NOT_REGISTERED_MESSAGE = "You aren't registered for this event";

export interface OwnProfileWriteResult {
  /** The participation values this save replaced, in annual field names (read under the writer's locks). */
  preEdit: Record<string, unknown> | undefined;
  /** The patch keys that were written (present and not `undefined`). */
  writtenKeys: (keyof ParticipationPatch)[];
}

/**
 * A member's own profile save for the scope the page rendered (ADR-132). The caller has already
 * re-authorized the scope token; this writes the profile row and the scope's participation in ONE
 * transaction, so a failed half rolls the other back.
 *
 * Lock order (shared with registration, organizer decisions and admin member edits):
 * organizations FOR KEY SHARE, then the member's profiles row (the UPDATE here), then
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
export async function writeOwnProfileForScope(
  actor: { orgId: string; profileId: string },
  scope: RenderableEventScope,
  profileUpdate: Partial<typeof profiles.$inferInsert>,
  patch: ParticipationPatch,
): Promise<OwnProfileWriteResult> {
  const { orgId, profileId } = actor;
  const writtenKeys = (Object.keys(patch) as (keyof ParticipationPatch)[]).filter((key) => patch[key] !== undefined);

  const preEdit = await dbAdmin.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Tx;
    await lockOrganization(tx, orgId);

    const updated = await tx
      .update(profiles)
      .set(profileUpdate)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
      .returning({ id: profiles.id });
    if (updated.length === 0) throw new NotFoundError("Profile", profileId);

    const result = await writeParticipation(tx, { orgId, profileId, scope: participationScopeOf(scope) }, patch, {
      create: false,
      capturePreEdit: true,
    });
    if (scope.kind === "event") {
      const registered =
        result.event.status === "written" && (await isVisibleParticipation(tx, orgId, result.event.participationId));
      if (!registered) throw new ValidationError(NOT_REGISTERED_MESSAGE);
    }
    return result.preEdit;
  });

  return { preEdit, writtenKeys };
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
async function isVisibleParticipation(tx: Tx, orgId: string, participationId: string): Promise<boolean> {
  const [row] = await tx
    .select({ status: eventParticipations.status })
    .from(eventParticipations)
    .where(and(eq(eventParticipations.orgId, orgId), eq(eventParticipations.id, participationId)))
    .limit(1);
  return row !== undefined && (MEMBER_VISIBLE_PARTICIPATION_STATUSES as readonly string[]).includes(row.status);
}
