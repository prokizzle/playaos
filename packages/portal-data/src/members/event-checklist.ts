/**
 * The volunteer's preparation checklist for one event (playa-0i3qp.4): the event's own
 * requirements (`event_requirements`), with the caller's self-attested completions.
 *
 * It is a preparation checklist, not a legal waiver: checking an item records who checked it,
 * when, and which version of the item they saw. Nothing here is a signature.
 */

import { dbAdmin } from "@playa-os/db/client";
import {
  eventParticipations,
  eventRequirementCompletions,
  eventRequirements,
  events,
  profiles,
} from "@playa-os/db/schema";
import { isDeadlockDetected } from "@playa-os/portal-infra/db/errors";
import { ConflictError, ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { upsertEventRequirementCompletion } from "./event-readiness";
import { type EventParticipationStatus, isActiveRegistration } from "./event-registration";
import {
  type EventRequirementCompletionMode,
  listProfilesWithPriorAttendance,
  loadEventComparisonYear,
  resolveMemberEventRequirements,
  toCompletionMode,
} from "./event-requirement-status";

/** Copy shown with every checklist. Keep the "not a waiver" sentence wherever the checklist appears. */
export const PREPARATION_CHECKLIST_NOTICE =
  "This is a preparation checklist to help you get ready for the event. Checking an item records that you " +
  "read or did it. It is not a legal waiver and does not sign anything.";

export interface MemberChecklistItem {
  id: string;
  title: string;
  description: string | null;
  required: boolean;
  completionMode: EventRequirementCompletionMode;
  templateVersion: number;
  /** Completed at the item's current version. An older-version completion reads as not completed. */
  completed: boolean;
  completedAt: string | null;
  /** False for organizer-confirmed items, and for every item of an archived event. */
  selfCompletable: boolean;
}

export interface MemberEventChecklist {
  eventId: string;
  participationStatus: EventParticipationStatus;
  /** Archived events are read-only: the checklist is shown but cannot change. */
  readOnly: boolean;
  items: MemberChecklistItem[];
}

export interface CompleteChecklistItemInput {
  orgId: string;
  profileId: string;
  eventId: string;
  requirementId: string;
  /** The item version the volunteer saw; a newer version must be re-read first. */
  requirementVersion: number;
}

const idSchema = z.string().uuid();

function assertIds(eventId: string, requirementId?: string): void {
  if (!idSchema.safeParse(eventId).success) throw new NotFoundError("Event", eventId);
  if (requirementId !== undefined && !idSchema.safeParse(requirementId).success) {
    throw new NotFoundError("Event requirement", requirementId);
  }
}

/**
 * The caller's checklist for a published or archived event, or null when they hold no active
 * registration (pending, confirmed or waitlisted). Draft, unknown and other-org events are 404.
 * First-timer-only items drop for returning volunteers, as in event readiness.
 */
export async function getMemberEventChecklist(
  orgId: string,
  profileId: string,
  eventId: string,
): Promise<MemberEventChecklist | null> {
  assertIds(eventId);
  const [event] = await dbAdmin
    .select({ status: events.status, startDate: events.startDate })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId), inArray(events.status, ["published", "archived"])))
    .limit(1);
  if (!event) throw new NotFoundError("Event", eventId);

  const [participation] = await dbAdmin
    .select({ status: eventParticipations.status })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, profileId),
      ),
    )
    .limit(1);
  if (!participation || !isActiveRegistration(participation.status)) return null;

  const comparisonYear = await loadEventComparisonYear(orgId, eventId, event.startDate);
  const [requirements, completions, priorAttendees] = await Promise.all([
    dbAdmin
      .select({
        id: eventRequirements.id,
        title: eventRequirements.title,
        description: eventRequirements.description,
        required: eventRequirements.required,
        firstTimerOnly: eventRequirements.firstTimerOnly,
        completionMode: eventRequirements.completionMode,
        templateVersion: eventRequirements.templateVersion,
      })
      .from(eventRequirements)
      .where(and(eq(eventRequirements.orgId, orgId), eq(eventRequirements.eventId, eventId)))
      .orderBy(asc(eventRequirements.sortOrder), asc(eventRequirements.id)),
    dbAdmin
      .select({
        requirementId: eventRequirementCompletions.requirementId,
        requirementVersion: eventRequirementCompletions.requirementVersion,
        completedAt: eventRequirementCompletions.completedAt,
      })
      .from(eventRequirementCompletions)
      .where(
        and(
          eq(eventRequirementCompletions.orgId, orgId),
          eq(eventRequirementCompletions.eventId, eventId),
          eq(eventRequirementCompletions.profileId, profileId),
        ),
      ),
    listProfilesWithPriorAttendance({ orgId, startDate: event.startDate, comparisonYear, profileId }),
  ]);

  const readOnly = event.status === "archived";
  const byId = new Map(requirements.map((requirement) => [requirement.id, requirement]));
  const completedAt = new Map(completions.map((completion) => [completion.requirementId, completion.completedAt]));
  const resolved = resolveMemberEventRequirements(
    requirements.map((requirement) => ({
      ...requirement,
      completionMode: toCompletionMode(requirement.completionMode),
    })),
    completions,
    priorAttendees.has(profileId),
  );
  const items = resolved.map((item) => ({
    ...item,
    required: byId.get(item.id)?.required ?? true,
    completedAt: item.completed ? (completedAt.get(item.id) ?? null) : null,
    selfCompletable: !readOnly && item.completionMode === "self_attest",
  }));
  return { eventId, participationStatus: participation.status, readOnly, items };
}

/**
 * Self-attest one checklist item. The event must be published (not draft, not archived), the
 * caller must hold an active registration for it, and the item must be self-attested and at the
 * version the caller saw. Completing again refreshes the time. Cancelling later keeps the record.
 *
 * Locks follow the registration order: the caller's profiles row FOR KEY SHARE, then the event
 * and participation rows FOR SHARE, then the requirement FOR SHARE (so its version cannot change
 * before the completion is written), so an archive or cancel either lands first (and this is
 * refused) or waits for it. The profile comes first because the completion insert takes FOR KEY
 * SHARE on it through the actor foreign key anyway; taken only there, after the event and
 * participation, it would wait on the same volunteer's register or cancel (which hold the
 * profile FOR UPDATE and then wait on the event or participation held here), a lock cycle.
 */
export async function completeEventChecklistItem(input: CompleteChecklistItemInput): Promise<void> {
  const { orgId, profileId, eventId, requirementId, requirementVersion } = input;
  assertIds(eventId, requirementId);
  await withChecklistErrors(() =>
    dbAdmin.transaction(async (tx) => {
      const [profile] = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)))
        .limit(1)
        .for("key share");
      if (!profile) throw new NotFoundError("Profile", profileId);

      const [event] = await tx
        .select({ status: events.status })
        .from(events)
        .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
        .limit(1)
        .for("share");
      if (!event || event.status === "draft") throw new NotFoundError("Event", eventId);
      if (event.status === "archived") throw new ConflictError("This event is archived and read-only.");

      const [participation] = await tx
        .select({ status: eventParticipations.status })
        .from(eventParticipations)
        .where(
          and(
            eq(eventParticipations.orgId, orgId),
            eq(eventParticipations.eventId, eventId),
            eq(eventParticipations.profileId, profileId),
          ),
        )
        .limit(1)
        .for("share");
      if (!participation || !isActiveRegistration(participation.status)) {
        throw new ConflictError("Register for this event before completing its checklist.");
      }

      const [requirement] = await tx
        .select({
          completionMode: eventRequirements.completionMode,
          templateVersion: eventRequirements.templateVersion,
        })
        .from(eventRequirements)
        .where(
          and(
            eq(eventRequirements.orgId, orgId),
            eq(eventRequirements.eventId, eventId),
            eq(eventRequirements.id, requirementId),
          ),
        )
        .limit(1)
        // FOR SHARE: an organizer's "re-acknowledge" bump (FOR UPDATE) cannot land between this
        // version check and the completion upsert. It comes after the event, as organizer edits lock it.
        .for("share");
      if (!requirement) throw new NotFoundError("Event requirement", requirementId);
      if (toCompletionMode(requirement.completionMode) !== "self_attest") {
        throw new ForbiddenError("An organizer confirms this item.");
      }
      if (requirement.templateVersion !== requirementVersion) {
        throw new ConflictError("This item changed. Refresh the page and try again.");
      }

      await upsertEventRequirementCompletion(tx, { orgId, eventId, profileId, requirementId, requirementVersion });
    }),
  );
}

async function withChecklistErrors<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    // A lock cycle with a writer outside the shared order is safe to retry.
    if (isDeadlockDetected(err)) {
      throw new ConflictError("This checklist is being changed by another request. Try again.");
    }
    throw err;
  }
}
