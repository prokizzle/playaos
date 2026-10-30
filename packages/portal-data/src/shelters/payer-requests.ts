import { dbAdmin } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema/camp-years";
import { profiles } from "@playa-os/db/schema/profiles";
import { shelterAssignments, shelterPayerRequests, shelters } from "@playa-os/db/schema/shelters";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { sendEmail } from "../email/client";
import { ShelterPayerRequestEmail } from "../email/templates/shelter-payer-request";
import { upsertCampYear } from "../queries/camp-years";

interface Actor {
  orgId: string;
  userId: string;
}
const failure = (code: "not_found" | "conflict" | "validation" | "forbidden", error: string) => ({
  ok: false as const,
  code,
  error,
});

export async function requestPayerShelter(input: Actor & { payerUserId: string; year?: number }) {
  if (input.userId === input.payerUserId) return failure("validation", "Choose another member as payer");
  let notification: { email: string; name: string; requester: string; year: number } | undefined;
  const result = await dbAdmin.transaction(async (tx) => {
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
    await upsertCampYear(input.userId, year.year, input.orgId, { shelterWizardDone: true }, tx);
    return { ok: true as const, value: { existingShelterId: null } };
  });
  if (result.ok && notification) {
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
  return result;
}

export async function listPendingPayerRequests(input: Actor & { year?: number }) {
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

export async function resolvePayerRequests(
  input: Actor & { shelterId: string; decisions: Array<{ assignmentId: string; approved: boolean }> },
) {
  if (new Set(input.decisions.map((d) => d.assignmentId)).size !== input.decisions.length)
    return failure("validation", "Duplicate request decisions");
  return dbAdmin.transaction(async (tx) => {
    const [shelter] = await tx
      .select()
      .from(shelters)
      .where(and(eq(shelters.id, input.shelterId), eq(shelters.orgId, input.orgId)))
      .for("update");
    if (!shelter) return failure("not_found", "Shelter not found");
    if (shelter.ownerUserId !== input.userId)
      return failure("forbidden", "Only the shelter owner can resolve payer requests");
    if (shelter.eventId !== null || shelter.year === null)
      return failure("validation", "Event-scoped shelters require event-specific payer requests");
    const requests = await tx
      .select()
      .from(shelterPayerRequests)
      .where(
        and(
          isNull(shelterPayerRequests.eventId),
          eq(shelterPayerRequests.orgId, input.orgId),
          eq(shelterPayerRequests.payerId, input.userId),
          eq(shelterPayerRequests.year, shelter.year),
          inArray(
            shelterPayerRequests.id,
            input.decisions.map((d) => d.assignmentId),
          ),
        ),
      )
      .for("update");
    if (requests.length !== input.decisions.length) return failure("not_found", "Payer request not found");
    const assigned = await tx
      .select({ userId: shelterAssignments.userId })
      .from(shelterAssignments)
      .where(and(eq(shelterAssignments.orgId, input.orgId), eq(shelterAssignments.shelterId, shelter.id)));
    const existing = new Set(assigned.map((row) => row.userId));
    const approvedIds = new Set(input.decisions.filter((d) => d.approved).map((d) => d.assignmentId));
    const additions = requests.filter((r) => approvedIds.has(r.id) && !existing.has(r.requesterId));
    if (assigned.length + additions.length > (shelter.maxOccupants ?? 1))
      return failure("conflict", "Shelter is at capacity");
    for (const request of requests) {
      if (approvedIds.has(request.id)) {
        await tx
          .insert(shelterAssignments)
          .values({
            orgId: input.orgId,
            shelterId: shelter.id,
            userId: request.requesterId,
            isOwner: false,
            status: "confirmed",
          })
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
