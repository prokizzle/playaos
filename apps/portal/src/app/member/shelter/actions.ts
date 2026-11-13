"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  eventParticipations,
  feeAssignments,
  feeTiers,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import {
  assertValidShelterData,
  assertValidShelterUpdate,
  isDimensionedType,
  isRvType,
  type ShelterType,
} from "@playa-os/portal-data/contracts/shelters";
import { notifyAdminsOfMemberChange } from "@playa-os/portal-data/notifications/logistics";
import { assertEventWritable } from "@playa-os/portal-data/org/event-writable";
import { lockOrgKeyShare } from "@playa-os/portal-data/participation/org-lock";
import { selectFeeTierName } from "@playa-os/portal-data/services/fee-calculator-utils";
import {
  inviteToShelter as inviteToShelterRecord,
  joinShelter as joinShelterRecord,
  leaveShelter as leaveShelterRecord,
  respondToInvite as respondToInviteRecord,
  type ShelterMembershipErrorCode,
} from "@playa-os/portal-data/shelters/membership";
import { lockShelterProfiles } from "@playa-os/portal-data/shelters/profile-lock";
import { invalidate } from "@playa-os/portal-infra/cache";
import {
  ConflictError,
  EventReadOnlyError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  withErrorHandling,
} from "@playa-os/portal-infra/errors";
import { isAdminRole } from "@playa-os/shared";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import type { InviteCandidate } from "@/components/shelters/invite-candidate-match";
import { resolveRenderedEvent } from "@/lib/request-event-context";

function throwShelterMembershipError(code: ShelterMembershipErrorCode, error: string): never {
  if (code === "not_found") throw new NotFoundError(error);
  if (code === "forbidden") throw new ForbiddenError(error);
  if (code === "conflict") throw new ConflictError(error);
  if (code === "read_only") throw new EventReadOnlyError();
  throw new Error(error);
}

export async function createShelter(renderedEventId: string | null, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_confirmed_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");

      const shelterType = formData.get("shelter_type") as string;
      const name = formData.get("name") as string;
      const maxOccupants = parseInt(formData.get("max_occupants") as string, 10) || 1;
      const rvLengthFt = formData.get("rv_length_ft") ? parseInt(formData.get("rv_length_ft") as string, 10) : null;
      const rvAmperage = formData.get("rv_amperage") ? parseInt(formData.get("rv_amperage") as string, 10) : null;
      const shelterLengthFt = formData.get("shelter_length_ft")
        ? parseFloat(formData.get("shelter_length_ft") as string)
        : null;
      const shelterWidthFt = formData.get("shelter_width_ft")
        ? parseFloat(formData.get("shelter_width_ft") as string)
        : null;
      const shelterHeightFt = formData.get("shelter_height_ft")
        ? parseFloat(formData.get("shelter_height_ft") as string)
        : null;
      const needsPower = formData.get("needs_power") === "true";
      const needsPumping = formData.get("needs_pumping") === "true";
      const shelterDescription = formData.get("shelter_description") as string | null;

      // Validate shelter data via DBC contract
      assertValidShelterData({
        shelter_type: shelterType as ShelterType,
        name,
        max_occupants: maxOccupants,
        rv_length_ft: rvLengthFt,
        rv_amperage: rvAmperage,
        shelter_length_ft: shelterLengthFt,
        shelter_width_ft: shelterWidthFt,
        shelter_height_ft: shelterHeightFt,
        needs_power: needsPower,
        needs_pumping: needsPumping,
        shelter_description: shelterDescription,
      });

      // Shelter identity and duplicates are scoped to the selected event.
      const existingShelter = await dbAdmin.query.shelters.findFirst({
        where: and(eq(shelters.ownerUserId, userId), eq(shelters.eventId, selectedEvent.id), eq(shelters.orgId, orgId)),
        columns: { id: true },
      });

      if (existingShelter) {
        throw new ConflictError("You already have a shelter registered for this event");
      }

      const rvFeeTier =
        isRvType(shelterType as ShelterType) && rvAmperage
          ? await dbAdmin.query.feeTiers.findFirst({
              where: and(
                eq(feeTiers.orgId, orgId),
                eq(feeTiers.eventId, selectedEvent.id),
                eq(feeTiers.name, selectFeeTierName(shelterType as ShelterType, rvAmperage)),
                eq(feeTiers.isActive, true),
              ),
              columns: { id: true },
            })
          : null;
      if (isRvType(shelterType as ShelterType) && rvAmperage && !rvFeeTier) {
        throw new ValidationError("This event has not configured an RV fee tier");
      }
      if (rvFeeTier) {
        const existingFeeAssignment = await dbAdmin.query.feeAssignments.findFirst({
          where: and(
            eq(feeAssignments.orgId, orgId),
            eq(feeAssignments.eventId, selectedEvent.id),
            eq(feeAssignments.userId, userId),
            eq(feeAssignments.feeType, "addon"),
          ),
          columns: { feeTierId: true },
        });
        if (existingFeeAssignment && existingFeeAssignment.feeTierId !== rvFeeTier.id) {
          throw new ConflictError("An RV add-on fee is already assigned for this event");
        }
      }

      const shelter = await dbAdmin.transaction(async (tx) => {
        // Lock order (event-row-lock-order.md): the org, then the member's profile, before the
        // shelter and the event. The inserts reference both; reached late, the member's registration
        // holding the profile and waiting for the event could deadlock with this write.
        await lockOrgKeyShare(tx, orgId);
        await lockShelterProfiles(tx, orgId, [userId]);
        // resolveRenderedEvent ran before the transaction. Hold the event FOR SHARE until commit so
        // an archive cannot land between that check and these writes (ADR-132).
        await assertEventWritable(tx, orgId, selectedEvent.id);
        const [createdShelter] = await tx
          .insert(shelters)
          .values({
            ownerUserId: userId,
            name,
            shelterType,
            rvLengthFt,
            rvAmperage,
            shelterLengthFt: shelterLengthFt != null ? String(shelterLengthFt) : null,
            shelterWidthFt: shelterWidthFt != null ? String(shelterWidthFt) : null,
            shelterHeightFt: shelterHeightFt != null ? String(shelterHeightFt) : null,
            needsPower,
            needsPumping,
            shelterDescription: shelterDescription || null,
            maxOccupants,
            eventId: selectedEvent.id,
            year: null,
            orgId,
          })
          .returning();

        if (!createdShelter) throw new NotFoundError("Shelter");

        await tx.insert(shelterAssignments).values({
          shelterId: createdShelter.id,
          eventId: selectedEvent.id,
          userId,
          isOwner: true,
          status: "confirmed",
          orgId,
        });

        if (rvFeeTier) {
          await tx
            .insert(feeAssignments)
            .values({ orgId, eventId: selectedEvent.id, userId, feeTierId: rvFeeTier.id, feeType: "addon" })
            .onConflictDoNothing({
              target: [feeAssignments.orgId, feeAssignments.eventId, feeAssignments.userId, feeAssignments.feeType],
              where: isNotNull(feeAssignments.eventId),
            });
        }
        return createdShelter;
      });

      // Notify admins opted into logistics notifications
      const profile = await dbAdmin.query.profiles.findFirst({
        where: eq(profiles.id, userId),
        columns: { name: true },
      });
      notifyAdminsOfMemberChange({
        memberName: profile?.name || "A member",
        memberId: userId,
        changeType: "Shelter",
        changeDetails: [`Registered a new ${shelterType} shelter: "${name}"`],
        orgId,
      });

      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_CREATED, { shelterId: shelter.id, shelterType });
      return { shelterId: shelter.id };
    },
    { action: "createShelter" },
  );
}

export async function joinShelter(renderedEventId: string | null, shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_confirmed_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");
      const result = await joinShelterRecord({
        db: dbAdmin,
        orgId,
        userId,
        shelterId,
        eventId: selectedEvent.id,
        hideDrafts: !isAdminRole(role),
      });
      if (!result.ok) throwShelterMembershipError(result.code, result.error);
      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_JOINED, { shelterId });
    },
    { action: "joinShelter" },
  );
}

export async function leaveShelter(renderedEventId: string | null, assignmentId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      // Leaving is cleanup: a cancelled or waitlisted member must still be able to release the spot.
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");
      const result = await leaveShelterRecord({
        db: dbAdmin,
        orgId,
        userId,
        assignmentId,
        eventId: selectedEvent.id,
        hideDrafts: !isAdminRole(role),
      });
      if (!result.ok) throwShelterMembershipError(result.code, result.error);
      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_LEFT, { assignmentId });
    },
    { action: "leaveShelter" },
  );
}

/**
 * Bounded candidate set for the shelter invite combobox (PLA-1054): members attending
 * the org's active camp year, minus the shelter owner and anyone already assigned or
 * invited to this shelter. Fetched once and searched locally client-side — replaces the
 * prior free-text search that surfaced every active/pending member org-wide, including
 * non-attending members, by full name.
 */
export async function getShelterInviteCandidates(
  renderedEventId: string | null,
  shelterId: string,
): Promise<InviteCandidate[]> {
  const { orgId, userId, role } = await requireOrgContext();
  // A read for an event that is no longer published (or no longer visible) lists nobody, as before;
  // other errors propagate.
  const selectedEvent = await resolveRenderedEvent(
    { orgId, profileId: userId, role },
    renderedEventId,
    "read_member_event",
  ).catch((error: unknown) => {
    if (error instanceof ForbiddenError || error instanceof NotFoundError) return undefined;
    throw error;
  });
  if (!selectedEvent) return [];

  // Only the shelter owner can see this — matches inviteToShelter's own ownership check.
  // Without it, any member could enumerate attending members (including emails) for a
  // shelter they don't own by calling this server action directly with its id.
  const shelter = await dbAdmin.query.shelters.findFirst({
    where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId), eq(shelters.eventId, selectedEvent.id)),
    columns: { id: true, ownerUserId: true },
  });
  if (!shelter || shelter.ownerUserId !== userId) return [];

  const excludedRows = await dbAdmin
    .select({ userId: shelterAssignments.userId })
    .from(shelterAssignments)
    .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));
  const excluded = new Set(excludedRows.map((r) => r.userId));

  const attendingRows = await dbAdmin
    .select({ userId: eventParticipations.profileId })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, selectedEvent.id),
        eq(eventParticipations.status, "confirmed"),
        eq(eventParticipations.attendanceResponse, "attending"),
      ),
    );
  const candidateIds = attendingRows.map((r) => r.userId).filter((id) => !excluded.has(id));
  if (candidateIds.length === 0) return [];

  return dbAdmin
    .select({ id: profiles.id, firstName: profiles.firstName, lastName: profiles.lastName, email: profiles.email })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, candidateIds)));
}

export async function inviteToShelter(renderedEventId: string | null, shelterId: string, inviteeUserId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_confirmed_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");
      const result = await inviteToShelterRecord({
        db: dbAdmin,
        orgId,
        ownerUserId: userId,
        shelterId,
        inviteeUserId,
        eventId: selectedEvent.id,
        hideDrafts: !isAdminRole(role),
      });
      if (!result.ok) throwShelterMembershipError(result.code, result.error);
      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_INVITE_SENT, { shelterId, inviteeUserId });
    },
    { action: "inviteToShelter" },
  );
}

export async function respondToInvite(renderedEventId: string | null, assignmentId: string, accept: boolean) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      // Only accepting needs confirmed participation; declining is cleanup any member can do.
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        accept ? "mutate_confirmed_own" : "mutate_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");
      const result = await respondToInviteRecord({
        db: dbAdmin,
        orgId,
        userId,
        assignmentId,
        accept,
        eventId: selectedEvent.id,
        hideDrafts: !isAdminRole(role),
      });
      if (!result.ok) throwShelterMembershipError(result.code, result.error);
      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_INVITE_RESPONDED, { assignmentId, accepted: accept });
    },
    { action: "respondToInvite" },
  );
}

export async function updateShelter(
  renderedEventId: string | null,
  shelterId: string,
  data: {
    name?: string | null;
    max_occupants?: number;
    rv_length_ft?: number | null;
    rv_amperage?: number | null;
    shelter_length_ft?: number | null;
    shelter_width_ft?: number | null;
    shelter_height_ft?: number | null;
    needs_power?: boolean;
    needs_pumping?: boolean;
    shelter_description?: string | null;
  },
) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_confirmed_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");

      // The shelter row, then its event FOR SHARE, are held to commit: an archive of the event waits for
      // this edit, and an edit started during an archive is refused (ADR-132, playa-0i3qp.11.2.33).
      const shelter = await dbAdmin.transaction(async (tx) => {
        // Lock order (event-row-lock-order.md): the org, then the member's profile, before the
        // shelter and the event. The inserts reference both; reached late, the member's registration
        // holding the profile and waiting for the event could deadlock with this write.
        await lockOrgKeyShare(tx, orgId);
        await lockShelterProfiles(tx, orgId, [userId]);
        const [shelter] = await tx
          .select({
            id: shelters.id,
            ownerUserId: shelters.ownerUserId,
            shelterType: shelters.shelterType,
            eventId: shelters.eventId,
            rvAmperage: shelters.rvAmperage,
          })
          .from(shelters)
          .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)))
          .for("update")
          .limit(1);

        // The same class as a shelter of another event below, so the two cannot be told apart.
        if (!shelter) throw new NotFoundError("Shelter");
        // The event check comes first, so a shelter of another event is "not found" whoever owns it
        // and its existence is not leaked (playa-0i3qp.11.29).
        if (shelter.eventId !== selectedEvent.id) throw new NotFoundError("Shelter");
        if (shelter.ownerUserId !== userId) throw new ConflictError("You can only edit your own shelter");
        await assertEventWritable(tx, orgId, shelter.eventId);

        // Validate update data via DBC contract
        assertValidShelterUpdate(shelter.shelterType as ShelterType, data);

        // Build update object
        const updates: Record<string, unknown> = {
          name: data.name || null,
          maxOccupants: data.max_occupants || 1,
        };

        // Only update RV fields if it's an RV/trailer
        if (isRvType(shelter.shelterType as ShelterType)) {
          updates.rvLengthFt = data.rv_length_ft;
          updates.rvAmperage = data.rv_amperage;

          // Keep the event-scoped add-on fee aligned with the RV's amperage. Only an amperage change
          // touches the fee, so editing the name or length never depends on the tier being configured.
          if (data.rv_amperage && data.rv_amperage !== shelter.rvAmperage) {
            const feeTier = await tx.query.feeTiers.findFirst({
              where: and(
                eq(feeTiers.orgId, orgId),
                eq(feeTiers.eventId, selectedEvent.id),
                eq(feeTiers.name, selectFeeTierName("rv", data.rv_amperage)),
                eq(feeTiers.isActive, true),
              ),
              columns: { id: true },
            });
            if (!feeTier) throw new ValidationError("This event has not configured an RV fee tier");
            await tx
              .insert(feeAssignments)
              .values({ orgId, eventId: selectedEvent.id, userId, feeTierId: feeTier.id, feeType: "addon" })
              .onConflictDoNothing({
                target: [feeAssignments.orgId, feeAssignments.eventId, feeAssignments.userId, feeAssignments.feeType],
                where: isNotNull(feeAssignments.eventId),
              });
            await tx
              .update(feeAssignments)
              .set({ feeTierId: feeTier.id, assignedAt: new Date().toISOString() })
              .where(
                and(
                  eq(feeAssignments.orgId, orgId),
                  eq(feeAssignments.eventId, selectedEvent.id),
                  eq(feeAssignments.userId, userId),
                  eq(feeAssignments.feeType, "addon"),
                ),
              );
          }
        }

        // Update dimension fields for dimensioned shelter types
        if (isDimensionedType(shelter.shelterType as ShelterType)) {
          updates.shelterLengthFt = data.shelter_length_ft != null ? String(data.shelter_length_ft) : null;
          updates.shelterWidthFt = data.shelter_width_ft != null ? String(data.shelter_width_ft) : null;
          updates.shelterHeightFt = data.shelter_height_ft != null ? String(data.shelter_height_ft) : null;
        }

        // Update vehicle-specific fields
        if (["car", "truck", "van"].includes(shelter.shelterType)) {
          updates.needsPower = data.needs_power ?? false;
          updates.needsPumping = data.needs_pumping ?? false;
        }

        // "other" type needs description
        if (shelter.shelterType === "other") {
          updates.shelterDescription = data.shelter_description ?? null;
        }

        await tx
          .update(shelters)
          .set(updates)
          .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));
        return shelter;
      });

      // Notify admins opted into logistics notifications
      const profile = await dbAdmin.query.profiles.findFirst({
        where: eq(profiles.id, userId),
        columns: { name: true },
      });
      notifyAdminsOfMemberChange({
        memberName: profile?.name || "A member",
        memberId: userId,
        changeType: "Shelter",
        changeDetails: [`Updated their ${shelter.shelterType} shelter`],
        orgId,
      });

      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_UPDATED, { shelterId });
      return undefined;
    },
    { action: "updateShelter" },
  );
}

export async function deleteShelter(renderedEventId: string | null, shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, role } = await requireOrgContext();
      // Deleting is cleanup: ownership is still checked below, but not confirmed participation.
      const selectedEvent = await resolveRenderedEvent(
        { orgId, profileId: userId, role },
        renderedEventId,
        "mutate_own",
      );
      if (!selectedEvent) throw new NotFoundError("Selected event");

      // Deleting also removes the event's add-on fee, a ledger change, so an archived event refuses it
      // like any other write: the shelter row, then its event FOR SHARE, are held to commit (ADR-132).
      const shelter = await dbAdmin.transaction(async (tx) => {
        const [shelter] = await tx
          .select({
            id: shelters.id,
            ownerUserId: shelters.ownerUserId,
            shelterType: shelters.shelterType,
            rvAmperage: shelters.rvAmperage,
            name: shelters.name,
            eventId: shelters.eventId,
          })
          .from(shelters)
          .where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)))
          .for("update")
          .limit(1);

        if (!shelter) throw new NotFoundError("Shelter");
        // The event check comes first, so a shelter of another event is "not found" whoever owns it
        // and its existence is not leaked (playa-0i3qp.11.29).
        if (shelter.eventId !== selectedEvent.id) throw new NotFoundError("Shelter");
        if (shelter.ownerUserId !== userId) throw new ConflictError("You can only delete your own shelter");
        await assertEventWritable(tx, orgId, shelter.eventId);

        // Clean up RV/trailer addon fee assignment
        if (isRvType(shelter.shelterType as ShelterType)) {
          await tx
            .delete(feeAssignments)
            .where(
              and(
                eq(feeAssignments.userId, userId),
                eq(feeAssignments.feeType, "addon"),
                eq(feeAssignments.eventId, selectedEvent.id),
                eq(feeAssignments.orgId, orgId),
              ),
            );
        }

        // Delete shelter (assignments cascade)
        await tx.delete(shelters).where(and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId)));
        return shelter;
      });

      // Notify admins
      const profile = await dbAdmin.query.profiles.findFirst({
        where: eq(profiles.id, userId),
        columns: { name: true },
      });
      notifyAdminsOfMemberChange({
        memberName: profile?.name || "A member",
        memberId: userId,
        changeType: "Shelter",
        changeDetails: [`Deleted their ${shelter.shelterType} shelter "${shelter.name || "Unnamed"}"`],
        orgId,
      });

      invalidate.memberShelter();
      track(userId, EVENTS.SHELTER_DELETED, { shelterId, shelterType: shelter.shelterType });
      return undefined;
    },
    { action: "deleteShelter" },
  );
}
