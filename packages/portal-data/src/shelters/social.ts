import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears } from "@playa-os/db/schema/camp-years";
import { organizations } from "@playa-os/db/schema/organizations";
import { profiles } from "@playa-os/db/schema/profiles";
import { shelterAssignments, shelters } from "@playa-os/db/schema/shelters";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, ilike, inArray, isNull, ne, notInArray } from "drizzle-orm";

import { sendEmail } from "../email/client";
import { ShelterJoinRequestEmail } from "../email/templates/shelter-join-request";
import { upsertCampYear } from "../queries/camp-years";
import { signShelterJoinToken, verifyShelterJoinToken } from "./join-token";

export class ShelterSocialError extends Error {
  constructor(
    public code: "not_found" | "forbidden" | "conflict" | "validation",
    message: string,
  ) {
    super(message);
  }
}

export async function listShelterInviteCandidates(input: { orgId: string; userId: string; shelterId: string }) {
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(isNull(shelters.eventId), eq(shelters.id, input.shelterId), eq(shelters.orgId, input.orgId)),
  });
  if (!shelter) throw new ShelterSocialError("not_found", "Shelter not found");
  if (shelter.year === null) throw new ShelterSocialError("validation", "Legacy shelter is missing its year");
  if (shelter.ownerUserId !== input.userId)
    throw new ShelterSocialError("forbidden", "Only the owner can invite members");
  const assigned = await dbAdmin
    .select({ userId: shelterAssignments.userId })
    .from(shelterAssignments)
    .where(and(eq(shelterAssignments.shelterId, shelter.id), eq(shelterAssignments.orgId, input.orgId)));
  return dbAdmin
    .select({
      id: profiles.id,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      name: profiles.name,
      email: profiles.email,
      profilePhotoPath: profiles.profilePhotoPath,
    })
    .from(profiles)
    .innerJoin(
      memberCampYears,
      and(
        eq(memberCampYears.userId, profiles.id),
        eq(memberCampYears.orgId, input.orgId),
        eq(memberCampYears.year, shelter.year),
        eq(memberCampYears.attendanceResponse, "attending"),
      ),
    )
    .where(
      and(
        eq(profiles.orgId, input.orgId),
        inArray(profiles.status, ["active", "pending"]),
        eq(profiles.isTestAccount, false),
        notInArray(profiles.id, [input.userId, ...assigned.map((a) => a.userId)]),
      ),
    )
    .orderBy(profiles.firstName, profiles.lastName, profiles.id);
}

/**
 * The pending reservation commits before the owner is emailed, so no provider call runs while
 * the shelter row lock is held and the link never points at a rolled-back assignment. Email
 * failure deletes the still-pending reservation (compensation) so the member can retry.
 */
export async function requestShelterJoin(input: { orgId: string; userId: string; shelterId: string }) {
  const reserved = await dbAdmin.transaction(async (tx) => {
    const [shelter] = await tx
      .select()
      .from(shelters)
      .where(and(isNull(shelters.eventId), eq(shelters.id, input.shelterId), eq(shelters.orgId, input.orgId)))
      .for("update");
    if (!shelter?.ownerUserId) throw new ShelterSocialError("not_found", "Shelter owner not found");
    if (shelter.eventId !== null || shelter.year === null)
      throw new ShelterSocialError("validation", "Event-scoped shelters require event-specific join requests");
    if (shelter.ownerUserId === input.userId)
      throw new ShelterSocialError("validation", "Cannot join your own shelter");
    const assigned = await tx
      .select({ userId: shelterAssignments.userId })
      .from(shelterAssignments)
      .where(and(eq(shelterAssignments.shelterId, shelter.id), eq(shelterAssignments.orgId, input.orgId)));
    if (assigned.some((row) => row.userId === input.userId))
      throw new ShelterSocialError("conflict", "Already assigned to this shelter");
    if (assigned.length >= (shelter.maxOccupants ?? 1))
      throw new ShelterSocialError("conflict", "Shelter is at capacity");
    const owner = await tx.query.profiles.findFirst({
      where: and(eq(profiles.id, shelter.ownerUserId), eq(profiles.orgId, input.orgId)),
    });
    const requester = await tx.query.profiles.findFirst({
      where: and(eq(profiles.id, input.userId), eq(profiles.orgId, input.orgId)),
    });
    const org = await tx.query.organizations.findFirst({ where: eq(organizations.id, input.orgId) });
    if (!owner?.email || !requester || !org) throw new ShelterSocialError("not_found", "Member or camp not found");
    const [assignment] = await tx
      .insert(shelterAssignments)
      .values({ orgId: input.orgId, shelterId: shelter.id, userId: input.userId, isOwner: false, status: "pending" })
      .returning({ id: shelterAssignments.id });
    if (!assignment) throw new Error("Failed to create shelter request");
    const token = signShelterJoinToken({
      assignmentId: assignment.id,
      shelterId: shelter.id,
      ownerUserId: shelter.ownerUserId,
      orgId: input.orgId,
    });
    const origin = org.customDomain && org.customDomainVerifiedAt ? `https://${org.customDomain}` : orgOrigin(org.slug);
    return { assignmentId: assignment.id, url: `${origin}/confirm/shelter/${token}`, shelter, owner, requester };
  });
  const { assignmentId, url, shelter, owner, requester } = reserved;
  if (!owner.email) throw new ShelterSocialError("not_found", "Member or camp not found");
  const shelterYear = shelter.year;
  if (shelterYear === null) throw new ShelterSocialError("validation", "Legacy shelter is missing its year");
  const sent = await sendEmail({
    to: owner.email,
    subject: `${requester.name ?? "A member"} wants to join your shelter`,
    react: ShelterJoinRequestEmail({
      ownerFirstName: owner.firstName,
      requesterName: requester.name ?? "A member",
      shelterName: shelter.name ?? "",
      confirmUrl: `${url}?action=confirm`,
      declineUrl: `${url}?action=decline`,
    }),
    emailType: "shelter_join_request",
    orgId: input.orgId,
    memberId: owner.id,
  });
  if (!sent.success) {
    await dbAdmin
      .delete(shelterAssignments)
      .where(
        and(
          eq(shelterAssignments.id, assignmentId),
          eq(shelterAssignments.orgId, input.orgId),
          eq(shelterAssignments.status, "pending"),
        ),
      );
    throw new Error("Failed to send shelter confirmation email");
  }
  // The request is committed and the owner already has the link, so a failure to mark the wizard
  // done must not fail the request (a retry would hit "Already assigned") or undo the reservation.
  await dbAdmin
    .transaction((tx) => upsertCampYear(input.userId, shelterYear, input.orgId, { shelterWizardDone: true }, tx))
    .catch((error: unknown) =>
      logError(error, { action: "requestShelterJoin.wizardDone", extra: { orgId: input.orgId, assignmentId } }),
    );
  return { id: assignmentId };
}

export async function previewShelterJoin(input: { orgId: string; token: string }) {
  const payload = verifyShelterJoinToken(input.token, input.orgId);
  if (!payload) throw new ShelterSocialError("forbidden", "Invalid or expired shelter token");
  const [row] = await dbAdmin
    .select({ shelterName: shelters.name, requesterName: profiles.name, status: shelterAssignments.status })
    .from(shelterAssignments)
    .innerJoin(
      shelters,
      and(
        eq(shelters.id, shelterAssignments.shelterId),
        eq(shelters.orgId, input.orgId),
        eq(shelters.ownerUserId, payload.ownerUserId),
        isNull(shelters.eventId),
      ),
    )
    .innerJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, input.orgId)))
    .where(
      and(
        eq(shelterAssignments.id, payload.assignmentId),
        eq(shelterAssignments.shelterId, payload.shelterId),
        eq(shelterAssignments.orgId, input.orgId),
      ),
    );
  if (!row) throw new ShelterSocialError("not_found", "Shelter request not found");
  return row;
}

export async function decideShelterJoin(input: { orgId: string; token: string; approved: boolean }) {
  const payload = verifyShelterJoinToken(input.token, input.orgId);
  if (!payload) throw new ShelterSocialError("forbidden", "Invalid or expired shelter token");
  return dbAdmin.transaction(async (tx) => {
    const [shelter] = await tx
      .select()
      .from(shelters)
      .where(and(isNull(shelters.eventId), eq(shelters.id, payload.shelterId), eq(shelters.orgId, input.orgId)))
      .for("update");
    if (!shelter || shelter.ownerUserId !== payload.ownerUserId)
      throw new ShelterSocialError("not_found", "Shelter request not found");
    const assignment = await tx.query.shelterAssignments.findFirst({
      where: and(
        eq(shelterAssignments.id, payload.assignmentId),
        eq(shelterAssignments.shelterId, shelter.id),
        eq(shelterAssignments.orgId, input.orgId),
      ),
    });
    if (!assignment) throw new ShelterSocialError("not_found", "Shelter request not found");
    if (assignment.status === "confirmed" && input.approved)
      return { success: true as const, status: "confirmed" as const };
    if (assignment.status !== "pending") throw new ShelterSocialError("conflict", "Request already resolved");
    const condition = and(
      eq(shelterAssignments.id, assignment.id),
      eq(shelterAssignments.orgId, input.orgId),
      eq(shelterAssignments.status, "pending"),
    );
    if (input.approved) {
      const assigned = await tx
        .select({ id: shelterAssignments.id })
        .from(shelterAssignments)
        .where(and(eq(shelterAssignments.shelterId, shelter.id), eq(shelterAssignments.orgId, input.orgId)));
      if (assigned.length > (shelter.maxOccupants ?? 1))
        throw new ShelterSocialError("conflict", "Shelter is at capacity");
      await tx.update(shelterAssignments).set({ status: "confirmed" }).where(condition);
    } else await tx.delete(shelterAssignments).where(condition);
    return { success: true as const, status: input.approved ? ("confirmed" as const) : ("declined" as const) };
  });
}

/** Minimal identity projection for the shelter wizard's payer/member picker. */
export async function searchShelterMembers(input: { orgId: string; userId: string; q: string }) {
  const pattern = `%${input.q.replace(/[\\%_]/g, "\\$&")}%`;
  return dbAdmin
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, input.orgId),
        ne(profiles.id, input.userId),
        eq(profiles.isTestAccount, false),
        inArray(profiles.status, ["active", "pending"]),
        ilike(profiles.name, pattern),
      ),
    )
    .orderBy(profiles.name, profiles.id)
    .limit(10);
}
