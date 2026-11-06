import { getEventById } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, inArray } from "drizzle-orm";

import { assertEventAccess, type EventAccessActor, type EventAccessOperation } from "./event-access";

export type EventContextSource = "url" | "preference";
export type EventContextSelection = { eventId: string; source: EventContextSource };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_STATUSES = new Set(["draft", "published", "archived"]);

function isEventStatus(value: string): value is "draft" | "published" | "archived" {
  return EVENT_STATUSES.has(value);
}

type ResolvedContextEvent = NonNullable<Awaited<ReturnType<typeof getEventById>>>;

/**
 * Outcome of an event selection with the reason for a refusal: `missing` is an unknown, foreign
 * or malformed id; `denied` is a real event of this org the operation may not use, with its status.
 */
export type EventContextResolution =
  | { status: "allowed"; event: ResolvedContextEvent }
  | { status: "denied"; eventStatus: "draft" | "published" | "archived" }
  | { status: "missing" };

/** Like resolveEventContextSelection, but says why a selection was refused. */
export async function resolveEventContextAccess(
  actor: EventAccessActor,
  selection: EventContextSelection,
  operation: EventAccessOperation,
): Promise<EventContextResolution> {
  if (!UUID_PATTERN.test(selection.eventId)) return { status: "missing" };

  const event = await getEventById(actor.orgId, selection.eventId);
  if (!event || !isEventStatus(event.status)) return { status: "missing" };

  let participation: { profileId: string; status: string } | null = null;
  if (operation !== "manage" && operation !== "read_roster") {
    const [row] = await dbAdmin
      .select({ profileId: eventParticipations.profileId, status: eventParticipations.status })
      .from(eventParticipations)
      .where(
        and(
          eq(eventParticipations.orgId, actor.orgId),
          eq(eventParticipations.eventId, event.id),
          eq(eventParticipations.profileId, actor.profileId),
          inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        ),
      )
      .limit(1);
    participation = row ?? null;
  }

  try {
    assertEventAccess(actor, { orgId: event.orgId, status: event.status }, participation, operation);
    return { status: "allowed", event };
  } catch (error) {
    if (error instanceof ForbiddenError) return { status: "denied", eventStatus: event.status };
    throw error;
  }
}

/**
 * Resolve a navigation preference only after validating tenant ownership and lifecycle access.
 * The source is used by the portal adapter to reject bad explicit URLs while ignoring stale
 * preferences; neither source grants access by itself.
 */
export async function resolveEventContextSelection(
  actor: EventAccessActor,
  selection: EventContextSelection,
  operation: EventAccessOperation,
) {
  const resolution = await resolveEventContextAccess(actor, selection, operation);
  return resolution.status === "allowed" ? resolution.event : undefined;
}
