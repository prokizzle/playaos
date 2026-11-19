import { dbAdmin } from "@playa-os/db/client";
import { memberNameSearch } from "@playa-os/db/queries";
import { eventParticipations, events, memberCampYears } from "@playa-os/db/schema";
import { organizations } from "@playa-os/db/schema/organizations";
import { profiles } from "@playa-os/db/schema/profiles";
import { shelterAssignments, shelters } from "@playa-os/db/schema/shelters";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, inArray, isNull, ne, notInArray } from "drizzle-orm";

import { sendEmail } from "../email/client";
import { ShelterJoinRequestEmail } from "../email/templates/shelter-join-request";
import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { isDraftEvent } from "./draft-visibility";
import { hasEventShelterEligibility } from "./event-eligibility";
import { signShelterJoinToken, verifyShelterJoinToken } from "./join-token";
import { lockShelterProfiles } from "./profile-lock";
import { logWizardDoneFailure, writeShelterWizardDone } from "./wizard-done";

export class ShelterSocialError extends Error {
  constructor(
    public code: "not_found" | "forbidden" | "conflict" | "validation",
    message: string,
  ) {
    super(message);
  }
}

export async function listShelterInviteCandidates(input: {
  orgId: string;
  userId: string;
  shelterId: string;
  eventId?: string;
  /** `!actorSeesDrafts(...)`: a draft event's shelter is then not found (ADR-128). */
  hideDrafts: boolean;
}) {
  const existing = await dbAdmin.query.shelters.findFirst({
    where: and(eq(shelters.id, input.shelterId), eq(shelters.orgId, input.orgId)),
    columns: { id: true, eventId: true, year: true },
  });
  if (
    !existing ||
    (input.eventId && existing.eventId !== input.eventId) ||
    (input.hideDrafts && (await isDraftEvent(dbAdmin, input.orgId, existing.eventId)))
  )
    throw new ShelterSocialError("not_found", "Shelter not found");
  const eventId = input.eventId ?? existing.eventId ?? undefined;
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(
      eventId ? eq(shelters.eventId, eventId) : isNull(shelters.eventId),
      eq(shelters.id, input.shelterId),
      eq(shelters.orgId, input.orgId),
    ),
  });
  if (!shelter) throw new ShelterSocialError("not_found", "Shelter not found");
  if (!eventId && shelter.year === null)
    throw new ShelterSocialError("validation", "Legacy shelter is missing its year");
  if (shelter.ownerUserId !== input.userId)
    throw new ShelterSocialError("forbidden", "Only the owner can invite members");
  const assigned = await dbAdmin
    .select({ userId: shelterAssignments.userId })
    .from(shelterAssignments)
    .where(and(eq(shelterAssignments.shelterId, shelter.id), eq(shelterAssignments.orgId, input.orgId)));
  const base = dbAdmin
    .select({
      id: profiles.id,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      name: profiles.name,
      email: profiles.email,
      profilePhotoPath: profiles.profilePhotoPath,
    })
    .from(profiles);
  const memberFilter = and(
    eq(profiles.orgId, input.orgId),
    inArray(profiles.status, ["active", "pending"]),
    eq(profiles.isTestAccount, false),
    notInArray(profiles.id, [input.userId, ...assigned.map((a) => a.userId)]),
  );
  if (eventId) {
    return base
      .innerJoin(
        eventParticipations,
        and(
          eq(eventParticipations.orgId, input.orgId),
          eq(eventParticipations.eventId, eventId),
          eq(eventParticipations.profileId, profiles.id),
          eq(eventParticipations.status, "confirmed"),
          eq(eventParticipations.attendanceResponse, "attending"),
        ),
      )
      .where(memberFilter)
      .orderBy(profiles.firstName, profiles.lastName, profiles.id);
  }
  const shelterYear = shelter.year;
  if (shelterYear === null) throw new ShelterSocialError("validation", "Legacy shelter is missing its year");
  return base
    .innerJoin(
      memberCampYears,
      and(
        eq(memberCampYears.userId, profiles.id),
        eq(memberCampYears.orgId, input.orgId),
        eq(memberCampYears.year, shelterYear),
        eq(memberCampYears.attendanceResponse, "attending"),
      ),
    )
    .where(memberFilter)
    .orderBy(profiles.firstName, profiles.lastName, profiles.id);
}

/**
 * The pending reservation commits before the owner is emailed, so no provider call runs while
 * the shelter row lock is held and the link never points at a rolled-back assignment. Email
 * failure deletes the still-pending reservation (compensation) so the member can retry.
 */
export async function requestShelterJoin(input: {
  orgId: string;
  userId: string;
  shelterId: string;
  eventId?: string;
  /** `!actorSeesDrafts(...)`: a draft event's shelter is then not found (ADR-128). */
  hideDrafts: boolean;
}) {
  const existing = await dbAdmin.query.shelters.findFirst({
    where: and(eq(shelters.id, input.shelterId), eq(shelters.orgId, input.orgId)),
    columns: { id: true, eventId: true },
  });
  if (
    !existing ||
    (input.eventId && existing.eventId !== input.eventId) ||
    (input.hideDrafts && (await isDraftEvent(dbAdmin, input.orgId, existing.eventId)))
  )
    throw new ShelterSocialError("not_found", "Shelter not found");
  const eventId = input.eventId ?? existing.eventId ?? undefined;
  const reserved = await dbAdmin.transaction(async (tx) => {
    // Lock order (event-row-lock-order.md): the org, then the requester's profile, before the
    // shelter and the event. The assignment insert takes both through its foreign keys; reached late,
    // the requester's registration holding the profile and waiting for the event could deadlock.
    await lockOrgKeyShare(tx, input.orgId);
    await lockShelterProfiles(tx, input.orgId, [input.userId]);
    const [shelter] = await tx
      .select()
      .from(shelters)
      .where(
        and(
          eventId ? eq(shelters.eventId, eventId) : isNull(shelters.eventId),
          eq(shelters.id, input.shelterId),
          eq(shelters.orgId, input.orgId),
        ),
      )
      .for("update");
    if (!shelter?.ownerUserId) throw new ShelterSocialError("not_found", "Shelter owner not found");
    if (shelter.eventId !== (eventId ?? null))
      throw new ShelterSocialError("validation", "Shelter does not belong to the selected event");
    if (!eventId && shelter.year === null)
      throw new ShelterSocialError("validation", "Legacy shelter is missing its year");
    if (eventId) {
      // ADR-132: hold the event FOR SHARE until commit, after the shelter lock, and refuse an
      // archived one. The status read below then sees a row no archive can change under us.
      await assertEventWritable(tx, input.orgId, eventId);
      const event = await tx.query.events.findFirst({
        where: and(eq(events.orgId, input.orgId), eq(events.id, eventId)),
        columns: { status: true },
      });
      if (event?.status !== "published")
        throw new ShelterSocialError("forbidden", "Shelter requests require a published event");
      const participation = await tx.query.eventParticipations.findFirst({
        where: and(
          eq(eventParticipations.orgId, input.orgId),
          eq(eventParticipations.eventId, eventId),
          eq(eventParticipations.profileId, input.userId),
          eq(eventParticipations.status, "confirmed"),
          eq(eventParticipations.attendanceResponse, "attending"),
        ),
        columns: { id: true },
      });
      if (!participation) throw new ShelterSocialError("forbidden", "Confirmed event participation is required");
    }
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
      .values({
        orgId: input.orgId,
        eventId: eventId ?? null,
        shelterId: shelter.id,
        userId: input.userId,
        isOwner: false,
        status: "pending",
      })
      .returning({ id: shelterAssignments.id });
    if (!assignment) throw new Error("Failed to create shelter request");
    const token = signShelterJoinToken({
      assignmentId: assignment.id,
      shelterId: shelter.id,
      ownerUserId: shelter.ownerUserId,
      orgId: input.orgId,
      eventId,
    });
    const origin = org.customDomain && org.customDomainVerifiedAt ? `https://${org.customDomain}` : orgOrigin(org.slug);
    return { assignmentId: assignment.id, url: `${origin}/confirm/shelter/${token}`, shelter, owner, requester };
  });
  const { assignmentId, url, shelter, owner, requester } = reserved;
  if (!owner.email) throw new ShelterSocialError("not_found", "Member or camp not found");
  const shelterYear = shelter.year;
  if (!eventId && shelterYear === null)
    throw new ShelterSocialError("validation", "Legacy shelter is missing its year");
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
    await releaseUnsentJoinRequest({ orgId: input.orgId, shelterId: shelter.id, assignmentId, eventId });
    throw new Error("Failed to send shelter confirmation email");
  }
  // The request is committed and the owner already has the link, so a failure to mark the wizard
  // done must not fail the request (a retry would hit "Already assigned") or undo the reservation.
  // An event shelter marks that event; a legacy shelter its year (playa-0i3qp.11.5.5).
  let scope: { eventId: string } | { year: number };
  if (eventId) {
    scope = { eventId };
  } else {
    if (shelterYear === null) throw new ShelterSocialError("validation", "Legacy shelter is missing its year");
    scope = { year: shelterYear };
  }
  const extra = { orgId: input.orgId, assignmentId };
  await dbAdmin
    .transaction((tx) =>
      writeShelterWizardDone(
        tx,
        { orgId: input.orgId, profileId: input.userId, scope },
        "requestShelterJoin.wizardDone",
        extra,
      ),
    )
    .catch(logWizardDoneFailure("requestShelterJoin.wizardDone", extra));
  return { id: assignmentId };
}

/**
 * Undo a join request whose email failed, in its own transaction after the email I/O. Lock order
 * (event-row-lock-order.md): the shelter, then its event FOR SHARE. An archive that committed while
 * the email was sending makes the event read-only (ADR-132), so the pending row stays and is logged.
 */
async function releaseUnsentJoinRequest(input: {
  orgId: string;
  shelterId: string;
  assignmentId: string;
  eventId: string | undefined;
}) {
  await dbAdmin
    .transaction(async (tx) => {
      await tx
        .select({ id: shelters.id })
        .from(shelters)
        .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, input.orgId)))
        .for("update");
      if (input.eventId) await assertEventWritable(tx, input.orgId, input.eventId);
      await tx
        .delete(shelterAssignments)
        .where(
          and(
            eq(shelterAssignments.id, input.assignmentId),
            eq(shelterAssignments.orgId, input.orgId),
            eq(shelterAssignments.status, "pending"),
          ),
        );
    })
    .catch((error: unknown) => {
      if (!(error instanceof EventReadOnlyError)) throw error;
      logError(error, { action: "requestShelterJoin.releaseUnsent", extra: { ...input, kept: true } });
    });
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
        payload.eventId ? eq(shelters.eventId, payload.eventId) : isNull(shelters.eventId),
      ),
    )
    .innerJoin(profiles, and(eq(profiles.id, shelterAssignments.userId), eq(profiles.orgId, input.orgId)))
    .where(
      and(
        eq(shelterAssignments.id, payload.assignmentId),
        eq(shelterAssignments.shelterId, payload.shelterId),
        eq(shelterAssignments.orgId, input.orgId),
        payload.eventId ? eq(shelterAssignments.eventId, payload.eventId) : isNull(shelterAssignments.eventId),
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
      .where(
        and(
          payload.eventId ? eq(shelters.eventId, payload.eventId) : isNull(shelters.eventId),
          eq(shelters.id, payload.shelterId),
          eq(shelters.orgId, input.orgId),
        ),
      )
      .for("update");
    if (!shelter || shelter.ownerUserId !== payload.ownerUserId)
      throw new ShelterSocialError("not_found", "Shelter request not found");
    // Approving and declining both write the event's rows: refused once it is archived (ADR-132).
    await assertEventWritable(tx, input.orgId, shelter.eventId);
    const assignment = await tx.query.shelterAssignments.findFirst({
      where: and(
        eq(shelterAssignments.id, payload.assignmentId),
        eq(shelterAssignments.shelterId, shelter.id),
        eq(shelterAssignments.orgId, input.orgId),
        payload.eventId ? eq(shelterAssignments.eventId, payload.eventId) : isNull(shelterAssignments.eventId),
      ),
    });
    if (!assignment) throw new ShelterSocialError("not_found", "Shelter request not found");
    if (assignment.status === "confirmed" && input.approved)
      return { success: true as const, status: "confirmed" as const };
    if (assignment.status !== "pending") throw new ShelterSocialError("conflict", "Request already resolved");
    // Recheck the requester at approval time: they may have opted out since requesting.
    if (
      input.approved &&
      payload.eventId &&
      !(await hasEventShelterEligibility(tx, {
        orgId: input.orgId,
        eventId: payload.eventId,
        profileId: assignment.userId,
      }))
    ) {
      throw new ShelterSocialError(
        "forbidden",
        "Shelter requests require confirmed participation in a published event",
      );
    }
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
  return dbAdmin
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, input.orgId),
        ne(profiles.id, input.userId),
        eq(profiles.isTestAccount, false),
        inArray(profiles.status, ["active", "pending"]),
        memberNameSearch(profiles.name, input.q.trim()),
      ),
    )
    .orderBy(profiles.name, profiles.id)
    .limit(10);
}
