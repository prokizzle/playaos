import { dbAdmin } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema/camp-years";
import { profiles } from "@playa-os/db/schema/profiles";
import { shelterAssignments, shelterPayerRequests, shelters } from "@playa-os/db/schema/shelters";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";

import { sendEmail } from "../email/client";
import { ShelterPayerRequestEmail } from "../email/templates/shelter-payer-request";
import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { eligibleEventShelterProfileIds, hasEventShelterEligibility } from "./event-eligibility";
import { lockShelterProfiles, payerRequestRequesterIds } from "./profile-lock";
import { logWizardDoneFailure, writeShelterWizardDone } from "./wizard-done";

interface Actor {
  orgId: string;
  userId: string;
}
const failure = (code: "not_found" | "conflict" | "validation" | "forbidden" | "read_only", error: string) => ({
  ok: false as const,
  code,
  error,
});

/**
 * Event scope (ADR-132): the caller resolves it first. With `eventId` the request, the payer's
 * shelter and the requester's wizard flag are the event's, and `year` only labels the email.
 * Without it, the annual (`event_id IS NULL`) rows for `year` or the active camp year.
 */
interface PayerScope {
  year?: number;
  eventId?: string;
}

export async function requestPayerShelter(input: Actor & PayerScope & { payerUserId: string }) {
  if (input.userId === input.payerUserId) return failure("validation", "Choose another member as payer");
  if (input.eventId) return requestEventPayerShelter({ ...input, eventId: input.eventId });
  let notification: { email: string; name: string; requester: string; year: number } | undefined;
  const result = await dbAdmin.transaction(async (tx) => {
    // The org before the profiles: the payer-request insert takes it through its foreign key, and an
    // admin member edit holding the org FOR UPDATE waits for these profiles.
    await lockOrgKeyShare(tx, input.orgId);
    const year = await tx.query.campYears.findFirst({
      columns: { year: true },
      where: and(
        eq(campYears.orgId, input.orgId),
        input.year === undefined ? eq(campYears.status, "active") : eq(campYears.year, input.year),
      ),
    });
    if (!year) return failure("validation", "Camp year not found");
    const members = await tx
      .select({ id: profiles.id, name: profiles.name, email: profiles.email })
      .from(profiles)
      .where(and(eq(profiles.orgId, input.orgId), inArray(profiles.id, [input.userId, input.payerUserId])))
      .orderBy(profiles.id)
      .for("update");
    if (members.length !== 2) return failure("not_found", "Member not found");
    const shelter = await tx.query.shelters.findFirst({
      columns: { id: true },
      where: and(
        isNull(shelters.eventId),
        eq(shelters.orgId, input.orgId),
        eq(shelters.ownerUserId, input.payerUserId),
        eq(shelters.year, year.year),
      ),
    });
    if (shelter) return { ok: true as const, value: { existingShelterId: shelter.id } };
    const inserted = await tx
      .insert(shelterPayerRequests)
      .values({ orgId: input.orgId, requesterId: input.userId, payerId: input.payerUserId, year: year.year })
      .onConflictDoNothing()
      .returning({ id: shelterPayerRequests.id });
    const payer = members.find((member) => member.id === input.payerUserId);
    if (inserted.length > 0 && payer?.email)
      notification = {
        email: payer.email,
        name: payer.name ?? "Camp Mate",
        requester: members.find((member) => member.id === input.userId)?.name ?? "A member",
        year: year.year,
      };
    // Legacy shelter: the year scope, mirrored onto the year's main event (playa-0i3qp.11.5.5).
    await writeShelterWizardDone(
      tx,
      { orgId: input.orgId, profileId: input.userId, scope: { year: year.year } },
      "shelter-payer-request/wizard-done",
      {},
    );
    return { ok: true as const, value: { existingShelterId: null } };
  });
  if (result.ok && notification) await notifyPayer(input, notification);
  return result;
}

async function requestEventPayerShelter(
  input: Actor & { payerUserId: string; eventId: string; year?: number },
): Promise<ReturnType<typeof failure> | { ok: true; value: { existingShelterId: string | null } }> {
  const { orgId, eventId } = input;
  let notification: { email: string; name: string; requester: string; year: number } | undefined;
  const result = await dbAdmin.transaction(async (tx) => {
    // The org before the profiles: the payer-request insert takes it through its foreign key, and an
    // admin member edit holding the org FOR UPDATE waits for these profiles.
    await lockOrgKeyShare(tx, orgId);
    const members = await tx
      .select({ id: profiles.id, name: profiles.name, email: profiles.email })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, [input.userId, input.payerUserId])))
      .orderBy(profiles.id)
      .for("update");
    if (members.length !== 2) return failure("not_found", "Member not found");
    // ADR-132 and the lock order: the event FOR SHARE before the eligibility query's participation
    // lock, as every event writer takes them (context/knowledge/patterns/event-row-lock-order.md).
    try {
      await assertEventWritable(tx, orgId, eventId);
    } catch (error) {
      if (error instanceof EventReadOnlyError) return failure("read_only", error.message);
      throw error;
    }
    if (!(await hasEventShelterEligibility(tx, { orgId, eventId, profileId: input.userId })))
      return failure("forbidden", "Shelter requests require confirmed participation in a published event");
    const shelter = await tx.query.shelters.findFirst({
      columns: { id: true },
      where: and(eq(shelters.eventId, eventId), eq(shelters.orgId, orgId), eq(shelters.ownerUserId, input.payerUserId)),
    });
    if (shelter) return { ok: true as const, value: { existingShelterId: shelter.id } };
    const inserted = await tx
      .insert(shelterPayerRequests)
      .values({ orgId, eventId, requesterId: input.userId, payerId: input.payerUserId, year: null })
      .onConflictDoNothing()
      .returning({ id: shelterPayerRequests.id });
    const payer = members.find((member) => member.id === input.payerUserId);
    if (inserted.length > 0 && payer?.email && input.year !== undefined)
      notification = {
        email: payer.email,
        name: payer.name ?? "Camp Mate",
        requester: members.find((member) => member.id === input.userId)?.name ?? "A member",
        year: input.year,
      };
    return { ok: true as const, value: { existingShelterId: null } };
  });
  if (result.ok && result.value.existingShelterId === null) {
    // The request is committed; a failure to mark the wizard done must not undo it.
    await dbAdmin
      .transaction((tx) =>
        writeShelterWizardDone(
          tx,
          { orgId, profileId: input.userId, scope: { eventId } },
          "shelter-payer-request/wizard-done",
          {},
        ),
      )
      .catch(logWizardDoneFailure("shelter-payer-request/wizard-done", { orgId, eventId }));
  }
  if (result.ok && notification) await notifyPayer(input, notification);
  return result;
}

async function notifyPayer(
  input: Actor & { payerUserId: string },
  notification: { email: string; name: string; requester: string; year: number },
) {
  try {
    const sent = await sendEmail({
      to: notification.email,
      subject: `${notification.requester} wants to join your RV`,
      react: ShelterPayerRequestEmail({
        payerName: notification.name,
        requesterName: notification.requester,
        year: notification.year,
      }),
      emailType: "shelter_payer_request",
      memberId: input.payerUserId,
      orgId: input.orgId,
    });
    if (!sent.success) logError(sent.error, { action: "shelter-payer-request/email", extra: { orgId: input.orgId } });
  } catch (error) {
    logError(error, { action: "shelter-payer-request/email", extra: { orgId: input.orgId } });
  }
}

export async function listPendingPayerRequests(input: Actor & PayerScope) {
  if (input.eventId) {
    return dbAdmin
      .select({ assignmentId: shelterPayerRequests.id, userId: shelterPayerRequests.requesterId, name: profiles.name })
      .from(shelterPayerRequests)
      .innerJoin(profiles, and(eq(profiles.id, shelterPayerRequests.requesterId), eq(profiles.orgId, input.orgId)))
      .where(
        and(
          eq(shelterPayerRequests.eventId, input.eventId),
          eq(shelterPayerRequests.orgId, input.orgId),
          eq(shelterPayerRequests.payerId, input.userId),
        ),
      )
      .orderBy(shelterPayerRequests.createdAt, shelterPayerRequests.id);
  }
  const year = await dbAdmin.query.campYears.findFirst({
    columns: { year: true },
    where: and(
      eq(campYears.orgId, input.orgId),
      input.year === undefined ? eq(campYears.status, "active") : eq(campYears.year, input.year),
    ),
  });
  if (!year) return [];
  return dbAdmin
    .select({ assignmentId: shelterPayerRequests.id, userId: shelterPayerRequests.requesterId, name: profiles.name })
    .from(shelterPayerRequests)
    .innerJoin(profiles, and(eq(profiles.id, shelterPayerRequests.requesterId), eq(profiles.orgId, input.orgId)))
    .where(
      and(
        isNull(shelterPayerRequests.eventId),
        eq(shelterPayerRequests.orgId, input.orgId),
        eq(shelterPayerRequests.payerId, input.userId),
        eq(shelterPayerRequests.year, year.year),
      ),
    )
    .orderBy(shelterPayerRequests.createdAt, shelterPayerRequests.id);
}

/**
 * Resolve payer requests into the owner's shelter. The shelter decides the scope: an event
 * shelter takes that event's requests, an annual one its year's. A sent `eventId` must match
 * the shelter, otherwise 404.
 */

export async function resolvePayerRequests(
  input: Actor & {
    shelterId: string;
    eventId?: string;
    decisions: Array<{ assignmentId: string; approved: boolean }>;
  },
) {
  if (new Set(input.decisions.map((d) => d.assignmentId)).size !== input.decisions.length)
    return failure("validation", "Duplicate request decisions");
  const requestIds = input.decisions.map((d) => d.assignmentId);
  return dbAdmin.transaction(async (tx) => {
    // Lock order (event-row-lock-order.md): the org, then every profile the approvals reference
    // (payer and requesters, id order), before the shelter, the requests and the event. The
    // assignment upserts take those profiles through their foreign keys; reached late, a requester's
    // registration holding the profile and waiting for the event could deadlock. The requesters are
    // only known from the request rows, so read them unlocked here and re-check them once locked.
    await lockOrgKeyShare(tx, input.orgId);
    const requesterIds = await payerRequestRequesterIds(tx, input.orgId, input.userId, requestIds);
    await lockShelterProfiles(tx, input.orgId, [input.userId, ...requesterIds]);
    const [shelter] = await tx
      .select()
      .from(shelters)
      .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, input.orgId)))
      .for("update");
    if (!shelter || (input.eventId && shelter.eventId !== input.eventId))
      return failure("not_found", "Shelter not found");
    if (shelter.ownerUserId !== input.userId)
      return failure("forbidden", "Only the shelter owner can resolve payer requests");
    const eventId = shelter.eventId;
    // ADR-132: approving or declining on an archived event's shelter is refused. The event stays
    // FOR SHARE until commit, after the shelter lock, so an archive cannot slip in before the writes.
    try {
      await assertEventWritable(tx, input.orgId, eventId);
    } catch (error) {
      if (error instanceof EventReadOnlyError) return failure("read_only", error.message);
      throw error;
    }
    if (eventId === null && shelter.year === null) return failure("validation", "Legacy shelter is missing its year");
    const requests = await tx
      .select()
      .from(shelterPayerRequests)
      .where(
        and(
          eventId
            ? eq(shelterPayerRequests.eventId, eventId)
            : and(isNull(shelterPayerRequests.eventId), eq(shelterPayerRequests.year, shelter.year as number)),
          eq(shelterPayerRequests.orgId, input.orgId),
          eq(shelterPayerRequests.payerId, input.userId),
          inArray(
            shelterPayerRequests.id,
            input.decisions.map((d) => d.assignmentId),
          ),
        ),
      )
      .for("update");
    if (requests.length !== input.decisions.length) return failure("not_found", "Payer request not found");
    if (requests.some((request) => !requesterIds.includes(request.requesterId)))
      return failure("conflict", "Payer requests changed while they were being resolved. Try again.");
    const assigned = await tx
      .select({ userId: shelterAssignments.userId })
      .from(shelterAssignments)
      .where(and(eq(shelterAssignments.orgId, input.orgId), eq(shelterAssignments.shelterId, shelter.id)));
    const existing = new Set(assigned.map((row) => row.userId));
    const approvedIds = new Set(input.decisions.filter((d) => d.approved).map((d) => d.assignmentId));
    const additions = requests.filter((r) => approvedIds.has(r.id) && !existing.has(r.requesterId));
    if (assigned.length + additions.length > (shelter.maxOccupants ?? 1))
      return failure("conflict", "Shelter is at capacity");
    // Every approval confirms a placement, including one that upgrades an existing invite, so each
    // approved requester must still be a confirmed attending participant of the event.
    if (eventId) {
      const approvedRequesterIds = [
        ...new Set(requests.filter((r) => approvedIds.has(r.id)).map((r) => r.requesterId)),
      ];
      const eligibleIds = await eligibleEventShelterProfileIds(tx, {
        orgId: input.orgId,
        eventId,
        profileIds: approvedRequesterIds,
      });
      if (approvedRequesterIds.some((id) => !eligibleIds.has(id)))
        return failure("forbidden", "Shelter requests require confirmed participation in a published event");
    }
    for (const request of requests) {
      if (approvedIds.has(request.id)) {
        const values = {
          orgId: input.orgId,
          shelterId: shelter.id,
          eventId,
          userId: request.requesterId,
          isOwner: false,
          status: "confirmed",
        };
        if (eventId)
          await tx
            .insert(shelterAssignments)
            .values(values)
            .onConflictDoUpdate({
              target: [
                shelterAssignments.orgId,
                shelterAssignments.eventId,
                shelterAssignments.shelterId,
                shelterAssignments.userId,
              ],
              targetWhere: isNotNull(shelterAssignments.eventId),
              set: { status: "confirmed" },
            });
        else
          await tx
            .insert(shelterAssignments)
            .values(values)
            .onConflictDoUpdate({
              target: [shelterAssignments.shelterId, shelterAssignments.userId],
              targetWhere: isNull(shelterAssignments.eventId),
              set: { status: "confirmed" },
            });
      }
      await tx
        .delete(shelterPayerRequests)
        .where(
          and(
            eq(shelterPayerRequests.id, request.id),
            eq(shelterPayerRequests.orgId, input.orgId),
            eq(shelterPayerRequests.payerId, input.userId),
          ),
        );
    }
    return { ok: true as const, value: { success: true as const } };
  });
}
