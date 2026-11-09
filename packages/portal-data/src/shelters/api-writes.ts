/**
 * The `/api/v1/shelters` writes that call `@playa-os/db` shelter queries directly, each run in one
 * transaction that refuses an archived event (ADR-132, playa-0i3qp.11.2.34). The route's write-mode
 * scope is a fast-fail; this check holds the event FOR SHARE until commit, so an archive cannot land
 * between the check and the write.
 *
 * Lock order (context/knowledge/patterns/event-row-lock-order.md): org FOR KEY SHARE, then any
 * profile the write references through a foreign key, then the shelter or assignment row FOR NO KEY
 * UPDATE, then the event FOR SHARE, then the write.
 * - `updateShelterFields` and `updateMemberShelterStatusChecked` set no profile column, so they
 *   start at the row (pinned in archived-event-writers.test.ts).
 * - `assignMemberToShelterChecked` inserts an assignment that references the member's profile, so
 *   it locks that profile before the shelter, as `joinShelter` does. Taking the event first
 *   deadlocked with a registration holding the profile and waiting for the event FOR UPDATE.
 *
 * A row missing from the scope returns not-found without writing. The write must not run unlocked:
 * at READ COMMITTED its own statement could match a row committed after the lock's SELECT, and that
 * row would skip the event check.
 * `POST /shelters` (create) has only the route fast-fail; its in-transaction check is
 * playa-0i3qp.11.2.43.
 */

import {
  assignMemberToShelter,
  lockMemberAssignmentInScope,
  lockShelterInScope,
  type ShelterScope,
  updateMemberShelterStatus,
  updateShelterById,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";

import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { lockShelterProfiles } from "./profile-lock";

type ShelterFields = Parameters<typeof updateShelterById>[2];
type AssignmentStatus = Parameters<typeof updateMemberShelterStatus>[3];

/** `assignMemberToShelter`'s own not-found result, for a shelter missing from the scope. */
const SHELTER_NOT_FOUND = {
  conflict: false as const,
  notFound: true as const,
  memberNotFound: false as const,
  assignment: undefined,
};

/** PATCH /shelters/{id}: the shelter's own fields. */
export async function updateShelterFields(orgId: string, id: string, data: ShelterFields, scope: ShelterScope = {}) {
  return dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const shelter = await lockShelterInScope(tx, orgId, id, scope);
    if (!shelter) return undefined;
    await assertEventWritable(tx, orgId, shelter.eventId);
    return updateShelterById(id, orgId, data, scope, tx);
  });
}

/** POST /shelters/{id}/assign: a member's new assignment. */
export async function assignMemberToShelterChecked(
  orgId: string,
  shelterId: string,
  memberId: string,
  scope: ShelterScope = {},
) {
  return dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    await lockShelterProfiles(tx, orgId, [memberId]);
    const shelter = await lockShelterInScope(tx, orgId, shelterId, scope);
    if (!shelter) return SHELTER_NOT_FOUND;
    await assertEventWritable(tx, orgId, shelter.eventId);
    return assignMemberToShelter(orgId, shelterId, memberId, scope, tx);
  });
}

/** PATCH /members/{memberId}/shelter: the status of a member's assignment to one shelter. */
export async function updateMemberShelterStatusChecked(
  orgId: string,
  memberId: string,
  shelterId: string,
  status: AssignmentStatus,
  scope: ShelterScope = {},
) {
  return dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const assignment = await lockMemberAssignmentInScope(tx, orgId, memberId, shelterId, scope);
    if (!assignment) return undefined;
    await assertEventWritable(tx, orgId, assignment.eventId);
    return updateMemberShelterStatus(orgId, memberId, shelterId, status, scope, tx);
  });
}
