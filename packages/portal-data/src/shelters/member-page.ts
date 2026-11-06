import { dbAdmin } from "@playa-os/db/client";
import { profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import { getActiveCampYear } from "../queries/active-year";

/**
 * The acting member's shelter page. With `eventId` (resolved by the caller, ADR-132) only that
 * event's shelters; otherwise the annual (`event_id IS NULL`) shelters for `year` (default: the
 * active camp year), so two events in one year never mix.
 */
export async function getMemberShelterPage(input: { orgId: string; userId: string; year?: number; eventId?: string }) {
  const { orgId, userId, eventId } = input;
  const inScope = eventId
    ? eq(shelters.eventId, eventId)
    : and(isNull(shelters.eventId), eq(shelters.year, input.year ?? (await getActiveCampYear(orgId))));
  const rows = await dbAdmin
    .select({
      id: shelters.id,
      name: shelters.name,
      shelterType: shelters.shelterType,
      ownerUserId: shelters.ownerUserId,
      maxOccupants: shelters.maxOccupants,
      rvLengthFt: shelters.rvLengthFt,
      rvAmperage: shelters.rvAmperage,
      shelterLengthFt: shelters.shelterLengthFt,
      shelterWidthFt: shelters.shelterWidthFt,
      shelterHeightFt: shelters.shelterHeightFt,
      needsPower: shelters.needsPower,
      needsPumping: shelters.needsPumping,
      shelterDescription: shelters.shelterDescription,
    })
    .from(shelters)
    .where(and(eq(shelters.orgId, orgId), inScope))
    .orderBy(desc(shelters.createdAt));
  const assignments = rows.length
    ? await dbAdmin
        .select({
          id: shelterAssignments.id,
          shelterId: shelterAssignments.shelterId,
          userId: shelterAssignments.userId,
          isOwner: shelterAssignments.isOwner,
          status: shelterAssignments.status,
          name: profiles.name,
        })
        .from(shelterAssignments)
        .innerJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, orgId)))
        .where(
          and(
            eq(shelterAssignments.orgId, orgId),
            eventId ? eq(shelterAssignments.eventId, eventId) : isNull(shelterAssignments.eventId),
            inArray(
              shelterAssignments.shelterId,
              rows.map((row) => row.id),
            ),
          ),
        )
        .orderBy(desc(shelterAssignments.isOwner), desc(shelterAssignments.createdAt))
    : [];
  const ownerIds = [...new Set(rows.map((row) => row.ownerUserId).filter((id): id is string => id !== null))];
  const owners = ownerIds.length
    ? await dbAdmin
        .select({ id: profiles.id, name: profiles.name })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, ownerIds)))
    : [];
  const names = new Map(owners.map((row) => [row.id, row.name]));
  const availableShelters = rows.map((row) => ({
    id: row.id,
    name: row.name,
    shelterType: row.shelterType,
    maxOccupants: row.maxOccupants ?? 1,
    rvLengthFt: row.rvLengthFt,
    rvAmperage: row.rvAmperage,
    shelterLengthFt: row.shelterLengthFt === null ? null : Number(row.shelterLengthFt),
    shelterWidthFt: row.shelterWidthFt === null ? null : Number(row.shelterWidthFt),
    shelterHeightFt: row.shelterHeightFt === null ? null : Number(row.shelterHeightFt),
    needsPower: row.needsPower,
    needsPumping: row.needsPumping,
    shelterDescription: row.shelterDescription,
    members: assignments
      .filter((assignment) => assignment.shelterId === row.id)
      .map((assignment) => ({
        id: assignment.userId,
        name: assignment.name,
        isOwner: assignment.isOwner ?? false,
        assignmentId: assignment.id,
        status: assignment.status ?? "confirmed",
      })),
  }));
  const current = assignments.find(
    (row) => row.userId === userId && (row.status === "confirmed" || row.status === "pending"),
  );
  const shelter = current ? availableShelters.find((row) => row.id === current.shelterId) : undefined;
  const pendingInvites = assignments
    .filter((row) => row.userId === userId && row.status === "invited")
    .flatMap((assignment) => {
      const row = rows.find((candidate) => candidate.id === assignment.shelterId);
      return row
        ? [
            {
              id: assignment.id,
              shelter: {
                id: row.id,
                name: row.name,
                shelterType: row.shelterType,
                ownerName: row.ownerUserId ? (names.get(row.ownerUserId) ?? null) : null,
              },
            },
          ]
        : [];
    });
  return {
    currentAssignment: current && shelter ? { id: current.id, isOwner: current.isOwner ?? false, shelter } : null,
    availableShelters,
    pendingInvites,
  };
}
