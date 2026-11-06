/**
 * Organizer writes and readiness for one event's preparation checklist (`event_requirements`,
 * playa-0i3qp.4). Admin authorization stays in the portal action layer; every query here is
 * scoped to the caller's `orgId` and the event.
 *
 * Requirements are created and edited, never deleted: completions cascade on requirement delete.
 * Editing text or the required flag keeps `templateVersion`; only an explicit
 * "require everyone to re-acknowledge" bumps it, which makes every earlier completion stale.
 */

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  eventParticipations,
  eventRequirementCompletions,
  eventRequirements,
  events,
  profiles,
} from "@playa-os/db/schema";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { ACTIVE_REGISTRATION_STATUSES, type EventParticipationStatus } from "../members/event-registration";
import {
  listProfilesWithPriorAttendance,
  listRequiredEventRequirements,
  loadEventComparisonYear,
  resolveMemberEventRequirements,
} from "../members/event-requirement-status";

export type EventRequirementRow = typeof eventRequirements.$inferSelect;

export interface EventRequirementWriteContext {
  orgId: string;
  /** Profile id of the organizer making the change, recorded in the write log. */
  actorProfileId: string;
}

export const REQUIREMENT_TITLE_MAX = 200;
export const REQUIREMENT_DESCRIPTION_MAX = 2000;

const titleSchema = z
  .string()
  .trim()
  .min(1, "Title is required")
  .max(REQUIREMENT_TITLE_MAX, `Title must be ${REQUIREMENT_TITLE_MAX} characters or fewer`);

/** Blank descriptions are stored as null. */
const descriptionSchema = z
  .string()
  .trim()
  .max(REQUIREMENT_DESCRIPTION_MAX, `Description must be ${REQUIREMENT_DESCRIPTION_MAX} characters or fewer`)
  .nullable()
  .transform((value) => (value ? value : null));

export const createEventRequirementSchema = z.object({
  title: titleSchema,
  description: descriptionSchema.optional(),
  required: z.boolean().optional(),
});
export type CreateEventRequirementInput = z.input<typeof createEventRequirementSchema>;

export const updateEventRequirementSchema = z.object({
  title: titleSchema.optional(),
  description: descriptionSchema.optional(),
  required: z.boolean().optional(),
  /** Bump the item's version so every volunteer has to acknowledge it again. */
  requireReacknowledgment: z.boolean().optional(),
});
export type UpdateEventRequirementInput = z.input<typeof updateEventRequirementSchema>;

const idSchema = z.string().uuid();

function parseOrThrow<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) fields[issue.path.join(".") || "requirement"] ??= issue.message;
  throw new ValidationError(result.error.issues[0]?.message ?? "Invalid checklist item", fields);
}

function assertId(resource: string, id: string): void {
  if (!idSchema.safeParse(id).success) throw new NotFoundError(resource, id);
}

/** Lock the event FOR SHARE so it cannot be archived mid-write; archived events are read-only. */
async function lockWritableEvent(tx: Tx, orgId: string, eventId: string): Promise<void> {
  const [event] = await tx
    .select({ status: events.status })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1)
    .for("share");
  if (!event) throw new NotFoundError("Event", eventId);
  if (event.status === "archived") throw new ConflictError("Archived events are read-only.");
}

/** Add a self-attested checklist item at the end of the event's list. */
export async function createEventRequirement(
  ctx: EventRequirementWriteContext,
  eventId: string,
  input: CreateEventRequirementInput,
): Promise<EventRequirementRow> {
  assertId("Event", eventId);
  const values = parseOrThrow(createEventRequirementSchema, input);
  const row = await dbAdmin.transaction(async (tx) => {
    await lockWritableEvent(tx, ctx.orgId, eventId);
    const [created] = await tx
      .insert(eventRequirements)
      .values({
        orgId: ctx.orgId,
        eventId,
        title: values.title,
        description: values.description ?? null,
        required: values.required ?? true,
        completionMode: "self_attest",
        sortOrder: sql`(select coalesce(max(${eventRequirements.sortOrder}), -1) + 1 from ${eventRequirements} where ${eventRequirements.orgId} = ${ctx.orgId} and ${eventRequirements.eventId} = ${eventId})`,
      })
      .returning();
    if (!created) throw new Error("Event requirement insert returned no row");
    return created;
  });
  logRequirementWrite(ctx, eventId, row.id, "create", ["title", "description", "required"], false);
  return row;
}

/**
 * Edit a checklist item's title, description or required flag. None of these changes its version;
 * `requireReacknowledgment: true` bumps `templateVersion` by one, so existing completions go stale.
 */
export async function updateEventRequirement(
  ctx: EventRequirementWriteContext,
  eventId: string,
  requirementId: string,
  input: UpdateEventRequirementInput,
): Promise<EventRequirementRow> {
  assertId("Event", eventId);
  assertId("Event requirement", requirementId);
  const { requireReacknowledgment, ...patch } = parseOrThrow(updateEventRequirementSchema, input);
  const result = await dbAdmin.transaction(async (tx) => {
    await lockWritableEvent(tx, ctx.orgId, eventId);
    const scope = and(
      eq(eventRequirements.orgId, ctx.orgId),
      eq(eventRequirements.eventId, eventId),
      eq(eventRequirements.id, requirementId),
    );
    const [current] = await tx.select().from(eventRequirements).where(scope).limit(1).for("update");
    if (!current) throw new NotFoundError("Event requirement", requirementId);

    const changed = (Object.keys(patch) as (keyof typeof patch)[]).filter(
      (key) => patch[key] !== undefined && patch[key] !== current[key],
    );
    const bump = requireReacknowledgment === true;
    if (changed.length === 0 && !bump) return { row: current, changed, bump };

    const set = Object.fromEntries(changed.map((key) => [key, patch[key]]));
    const [updated] = await tx
      .update(eventRequirements)
      .set({
        ...set,
        ...(bump ? { templateVersion: sql`${eventRequirements.templateVersion} + 1` } : {}),
        updatedAt: sql`now()`,
      })
      .where(scope)
      .returning();
    if (!updated) throw new NotFoundError("Event requirement", requirementId);
    return { row: updated, changed, bump };
  });
  if (result.changed.length > 0 || result.bump) {
    logRequirementWrite(ctx, eventId, requirementId, "update", result.changed, result.bump);
  }
  return result.row;
}

/** Every checklist item of one event, required or optional, in display order. */
export async function listEventRequirementsForAdmin(orgId: string, eventId: string): Promise<EventRequirementRow[]> {
  assertId("Event", eventId);
  return dbAdmin
    .select()
    .from(eventRequirements)
    .where(and(eq(eventRequirements.orgId, orgId), eq(eventRequirements.eventId, eventId)))
    .orderBy(asc(eventRequirements.sortOrder), asc(eventRequirements.id));
}

export interface ReadinessItem {
  requirementId: string;
  title: string;
  templateVersion: number;
  completed: boolean;
  completedAt: string | null;
  completedByProfileId: string | null;
  completedByName: string | null;
}

export interface ParticipantReadiness {
  participationId: string;
  profileId: string;
  name: string | null;
  email: string | null;
  status: EventParticipationStatus;
  items: ReadinessItem[];
  missingCount: number;
}

export interface EventRequirementReadiness {
  eventId: string;
  requirements: { id: string; title: string; templateVersion: number; firstTimerOnly: boolean }[];
  participants: ParticipantReadiness[];
}

/**
 * For one event: each active participant (pending, confirmed, waitlisted) against each required
 * item that applies to them, completed or missing. A completion counts only at the item's current
 * version, and first-timer-only items drop for returning volunteers, as in member readiness.
 */
export async function getEventRequirementReadiness(orgId: string, eventId: string): Promise<EventRequirementReadiness> {
  assertId("Event", eventId);
  const [event] = await dbAdmin
    .select({ startDate: events.startDate })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1);
  if (!event) throw new NotFoundError("Event", eventId);

  const comparisonYear = await loadEventComparisonYear(orgId, eventId, event.startDate);
  const [requirements, participants, completions, priorAttendees] = await Promise.all([
    listRequiredEventRequirements(orgId, eventId),
    dbAdmin
      .select({
        participationId: eventParticipations.id,
        profileId: eventParticipations.profileId,
        name: profiles.name,
        email: profiles.email,
        status: eventParticipations.status,
      })
      .from(eventParticipations)
      .innerJoin(profiles, and(eq(profiles.orgId, orgId), eq(profiles.id, eventParticipations.profileId)))
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, eventId),
          inArray(eventParticipations.status, [...ACTIVE_REGISTRATION_STATUSES]),
        ),
      )
      .orderBy(asc(eventParticipations.createdAt), asc(eventParticipations.id)),
    dbAdmin
      .select({
        profileId: eventRequirementCompletions.profileId,
        requirementId: eventRequirementCompletions.requirementId,
        requirementVersion: eventRequirementCompletions.requirementVersion,
        completedAt: eventRequirementCompletions.completedAt,
        completedByProfileId: eventRequirementCompletions.completedByProfileId,
      })
      .from(eventRequirementCompletions)
      .where(and(eq(eventRequirementCompletions.orgId, orgId), eq(eventRequirementCompletions.eventId, eventId))),
    listProfilesWithPriorAttendance({ orgId, startDate: event.startDate, comparisonYear }),
  ]);

  const completerNames = await loadProfileNames(orgId, completions, participants);
  const completionsByProfile = new Map<string, typeof completions>();
  for (const completion of completions) {
    completionsByProfile.set(completion.profileId, [
      ...(completionsByProfile.get(completion.profileId) ?? []),
      completion,
    ]);
  }

  return {
    eventId,
    requirements: requirements.map(({ id, title, templateVersion, firstTimerOnly }) => ({
      id,
      title,
      templateVersion,
      firstTimerOnly,
    })),
    participants: participants.map((participant) => {
      const own = completionsByProfile.get(participant.profileId) ?? [];
      const byRequirement = new Map(own.map((completion) => [completion.requirementId, completion]));
      const items = resolveMemberEventRequirements(requirements, own, priorAttendees.has(participant.profileId)).map(
        (item): ReadinessItem => {
          const completion = item.completed ? byRequirement.get(item.id) : undefined;
          const by = completion?.completedByProfileId ?? null;
          return {
            requirementId: item.id,
            title: item.title,
            templateVersion: item.templateVersion,
            completed: item.completed,
            completedAt: completion?.completedAt ?? null,
            completedByProfileId: by,
            completedByName: by ? (completerNames.get(by) ?? null) : null,
          };
        },
      );
      return { ...participant, items, missingCount: items.filter((item) => !item.completed).length };
    }),
  };
}

/** Names of the profiles that completed items, reusing participant names already loaded. */
async function loadProfileNames(
  orgId: string,
  completions: readonly { completedByProfileId: string | null }[],
  participants: readonly { profileId: string; name: string | null }[],
): Promise<Map<string, string | null>> {
  const names = new Map(participants.map((participant) => [participant.profileId, participant.name]));
  const missing = [
    ...new Set(completions.map((c) => c.completedByProfileId).filter((id): id is string => !!id && !names.has(id))),
  ];
  if (missing.length === 0) return names;
  const rows = await dbAdmin
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.id, missing)));
  return new Map([...names, ...rows.map((row) => [row.id, row.name] as const)]);
}

/** One structured log line per committed write: who changed which item, never the values. */
function logRequirementWrite(
  ctx: EventRequirementWriteContext,
  eventId: string,
  requirementId: string,
  action: "create" | "update",
  changedFields: readonly string[],
  versionBumped: boolean,
): void {
  logInfo(`Event requirement ${action}`, {
    action: `event_requirements.${action}`,
    extra: {
      orgId: ctx.orgId,
      eventId,
      requirementId,
      actorProfileId: ctx.actorProfileId,
      changedFields: [...changedFields],
      versionBumped,
    },
  });
}
