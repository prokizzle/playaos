import { InvalidNotificationRecipientError, listNotifications } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, events, notificationLog, profiles } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { NotFoundError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { enqueue } from "@playa-os/queue";
import { and, count, eq, inArray, type SQL, sql } from "drizzle-orm";

type Audience = "all" | "member" | "admin";

export const EVENT_RECIPIENT_MESSAGE =
  "One or more recipients do not take part in this event or are outside the audience";

/** The role filter an audience applies to the org's profiles; `all` filters nothing. */
function audienceCondition(audience: Audience): SQL | undefined {
  if (audience === "admin") return inArray(profiles.role, ["admin", "super_admin"]);
  if (audience === "member") return and(eq(profiles.role, "member"), inArray(profiles.status, ["active", "approved"]));
  return undefined;
}

/** Throws NotFound unless the event belongs to the org, so a foreign event never reaches the queue. */
async function assertOrgEvent(orgId: string, eventId: string): Promise<void> {
  const [event] = await dbAdmin
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.id, eventId), eq(events.orgId, orgId)))
    .limit(1);
  if (!event) throw new NotFoundError("Event", eventId);
}

/**
 * The audience's recipients. With `eventId` they are the event's member-visible participants
 * (playa-0i3qp.11.4.10), so a same-year sibling event's people never get the push; without it the
 * audience is org-wide, as before. Explicit `userIds` narrow the set, and an id outside it is an
 * invalid recipient. In an event push the audience still applies to named `userIds`, so an admin
 * push never reaches a plain participant; org-wide, named `userIds` replace the audience as before.
 */
async function resolveRecipients(input: {
  orgId: string;
  audience: Audience;
  userIds?: string[];
  eventId?: string;
}): Promise<string[]> {
  const idCondition = input.userIds ? inArray(profiles.id, input.userIds) : undefined;
  const audience = audienceCondition(input.audience);
  const conditions = [
    eq(profiles.orgId, input.orgId),
    ...(input.eventId ? [idCondition, audience] : [idCondition ?? audience]),
  ];
  const rows = input.eventId
    ? await dbAdmin
        .select({ id: profiles.id })
        .from(profiles)
        .innerJoin(
          eventParticipations,
          and(
            eq(eventParticipations.profileId, profiles.id),
            eq(eventParticipations.orgId, input.orgId),
            eq(eventParticipations.eventId, input.eventId),
            inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
          ),
        )
        .where(and(...conditions))
    : await dbAdmin.query.profiles.findMany({ columns: { id: true }, where: and(...conditions) });
  const ids = [...new Set(rows.map((row) => row.id))];
  if (input.userIds && input.userIds.length !== ids.length) {
    // An event push refuses a named recipient outside the event or the audience, not the org: say so.
    throw input.eventId
      ? new InvalidNotificationRecipientError(EVENT_RECIPIENT_MESSAGE)
      : new InvalidNotificationRecipientError();
  }
  return ids;
}

/** Real device delivery runs through the Expo consumer, which enforces topic preferences. */
export async function dispatchAdminPush(input: {
  orgId: string;
  actorProfileId: string;
  audience?: Audience;
  role?: Audience;
  userIds?: string[];
  /** Push to one event's participants only. Omitted, the audience is org-wide. */
  eventId?: string;
  category?: string;
  data?: Record<string, unknown>;
  title: string;
  body: string;
}) {
  const audience = input.audience ?? input.role ?? "all";
  const category = input.category ?? "admin_broadcast";
  const { eventId } = input;
  if (eventId) await assertOrgEvent(input.orgId, eventId);
  // Only the top-level eventId scopes and labels a push: a caller's data.eventId never survives,
  // or an org-wide push would be logged as one event's and show in its history.
  const extra = Object.fromEntries(Object.entries(input.data ?? {}).filter(([key]) => key !== "eventId"));
  const data = { ...extra, audience, sent_by: input.actorProfileId, ...(eventId ? { eventId } : {}) };
  const userIds = await resolveRecipients({
    orgId: input.orgId,
    audience,
    userIds: input.userIds ? [...new Set(input.userIds)] : undefined,
    eventId,
  });
  if (!userIds.length) return { queued: true as const, recipientCount: 0 };
  // An event push names its recipients and never a role: roles are org-wide (pushQueuePayloadSchema).
  await enqueue("push", {
    type: "push",
    orgId: input.orgId,
    userIds,
    title: input.title,
    body: input.body,
    category,
    data,
    ...(eventId ? { eventId } : {}),
    retryCount: 0,
  });
  await dbAdmin
    .insert(notificationLog)
    .values({ orgId: input.orgId, userIds, category, title: input.title, body: input.body, data, status: "queued" })
    .catch((error) => logError(error, { action: "adminPush.queuedAudit", extra: { orgId: input.orgId } }));
  return { queued: true as const, recipientCount: userIds.length };
}

/** The camp's push history; `eventId` keeps one event's pushes, read from the log's `data`. */
export async function adminPushHistory(orgId: string, input: { limit?: number; offset?: number; eventId?: string }) {
  const where = and(
    eq(notificationLog.orgId, orgId),
    input.eventId ? sql`${notificationLog.data}->>'eventId' = ${input.eventId}` : undefined,
  );
  const [notifications, totals] = await Promise.all([
    listNotifications(orgId, input),
    dbAdmin.select({ total: count() }).from(notificationLog).where(where),
  ]);
  return { notifications, total: totals[0]?.total ?? 0 };
}
