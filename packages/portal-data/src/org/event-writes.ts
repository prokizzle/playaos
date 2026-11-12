import { eventInYear, type Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventMigrationMappings, events } from "@playa-os/db/schema";
import { isDeadlockDetected, isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import {
  ConflictError,
  EventReadOnlyError,
  NotFoundError,
  ValidationError,
} from "@playa-os/portal-infra/errors/errors";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";

import {
  type EventConfiguration,
  type EventStatus,
  eventConfigurationSchema,
  isEventStatusTransitionAllowed,
} from "../contracts/events";
import { type LinkedYearDates, linkYearDates } from "../dates/link-year-dates";
import { lockOrgYearOwnership } from "../participation/org-lock";
import { transitionLifecycleYearEvent } from "../settings/camp-year-lifecycle";
import { eventIdsInLockOrder } from "./event-lock-order";
import { sameUuid } from "./uuid";

export type OrgEventRow = typeof events.$inferSelect;

type EventConfigurationInput = z.input<typeof eventConfigurationSchema>;

/** Create input. Status is not accepted: every new event starts as a draft. */
export type CreateOrgEventInput = Omit<EventConfigurationInput, "status">;

/** Update input. Status changes go through publishOrgEvent/archiveOrgEvent, never a patch. */
export type UpdateOrgEventPatch = Partial<Omit<EventConfigurationInput, "status">>;

export interface OrgEventWriteContext {
  orgId: string;
  /** Profile id of the organizer making the change, recorded in the write log. */
  actorProfileId: string;
}

const CONFIGURATION_KEYS = [
  "slug",
  "name",
  "description",
  "location",
  "status",
  "startDate",
  "endDate",
  "timezone",
  "registrationMode",
  "registrationOpensAt",
  "registrationClosesAt",
  "capacity",
  "preset",
  "featureOverrides",
  "referenceSource",
  "referenceId",
  "sourceEventId",
] as const satisfies readonly (keyof EventConfiguration)[];

/** Fields fixed once an event leaves draft: participants and schedules depend on them. */
const DRAFT_ONLY_KEYS = ["timezone", "startDate", "endDate"] as const;

/**
 * Create a draft event for one org. It never creates participations: people join an event
 * through registration or an organizer decision, not as a side effect of its creation.
 */
export async function createOrgEvent(ctx: OrgEventWriteContext, input: CreateOrgEventInput): Promise<OrgEventRow> {
  const config = withCanonicalSource(parseConfiguration({ ...input, status: "draft" }));

  const created = await withWriteErrors(config.slug, () =>
    dbAdmin.transaction(async (tx) => {
      // Year ownership is decided under the org row, before any other lock (playa-0i3qp.11.81).
      await lockOrgYearOwnership(tx, ctx.orgId);
      await assertCreateSourceInOrg(tx, ctx.orgId, config.sourceEventId);
      const [row] = await tx
        .insert(events)
        .values({ ...config, orgId: ctx.orgId })
        .returning();
      if (!row) throw new Error("Event insert returned no row");
      const year = startYear(row.startDate);
      return { row, linkedDates: year === null ? [] : [await linkYearDates(tx, ctx.orgId, year)] };
    }),
  );
  const setFields = CONFIGURATION_KEYS.filter((key) => key === "status" || key in input);
  logEventWrite(ctx, created.row.id, "create", setFields);
  logLinkedDates(ctx, created.linkedDates);
  return created.row;
}

/**
 * Edit an event's configuration. The merged row is validated, not the patch alone. Archived
 * events are read-only; once published, the slug, dates and timezone are fixed.
 */
export async function updateOrgEvent(
  ctx: OrgEventWriteContext,
  eventId: string,
  patch: UpdateOrgEventPatch,
): Promise<OrgEventRow> {
  const result = await withWriteErrors(patch.slug, () =>
    dbAdmin.transaction(async (tx) => {
      // A start date can move the event between years: decide ownership under the org row, taken
      // first (playa-0i3qp.11.81). Other edits keep the event-first order.
      if (patch.startDate !== undefined) {
        await lockOrgYearOwnership(tx, ctx.orgId);
        await lockRedateEventsInIdOrder(tx, ctx.orgId, eventId, patch.startDate, requestedSource(patch));
      }
      const { row, sourceFound } = await lockEventAndSource(tx, ctx.orgId, eventId, requestedSource(patch));
      const status = toEventStatus(row);
      if (status === "archived") throw new EventReadOnlyError(eventId);

      const current = toConfigurationInput(row);
      const next = withCanonicalSource(parseConfiguration({ ...current, ...definedEntries(patch), status }));
      const before = normalizedBaseline(current);
      assertFixedFieldsUnchanged(status, before, next);

      const changedFields = changedConfigurationKeys(before, next);
      if (changedFields.length === 0) return { row, changedFields, linkedDates: [] as LinkedYearDates[] };
      if (changedFields.includes("sourceEventId")) assertUpdateSource(row.id, next.sourceEventId, sourceFound);

      // Only the changed columns: `events_bike_rental_window_guard` is `AFTER UPDATE OF start_date,
      // end_date, timezone` and fires whenever the SET names them, even with unchanged values,
      // rescanning the event's bike reservations on a name-only edit.
      const changes = Object.fromEntries(changedFields.map((key) => [key, next[key]]));
      const [updated] = await tx
        .update(events)
        .set({ ...changes, updatedAt: sql`now()` })
        .where(scope(ctx.orgId, eventId))
        .returning();
      if (!updated) throw new NotFoundError("Event", eventId);
      // A draft whose start moves between years can change the owner of both years
      // (playa-0i3qp.11.81): the new year may now be this event's alone, and the year it left may now
      // be another event's (E2) alone. Both are linked. Every event the links lock was already taken
      // above in id order (`lockRedateEventsInIdOrder`), so the links' FOR SHARE re-locks are no-ops
      // and only the date rows are new (event-row-lock-order.md).
      const fromYear = startYear(row.startDate);
      const toYear = startYear(updated.startDate);
      const years = fromYear === toYear ? [] : [toYear, fromYear].filter((y): y is number => y !== null);
      const linkedDates: LinkedYearDates[] = [];
      for (const year of years) linkedDates.push(await linkYearDates(tx, ctx.orgId, year));
      return { row: updated, changedFields, linkedDates };
    }),
  );
  if (result.changedFields.length > 0) logEventWrite(ctx, eventId, "update", result.changedFields);
  logLinkedDates(ctx, result.linkedDates);
  return result.row;
}

/** Publish a draft. Publishing needs dates and a timezone; republishing is a no-op. */
export async function publishOrgEvent(ctx: OrgEventWriteContext, eventId: string): Promise<OrgEventRow> {
  return transitionOrgEvent(ctx, eventId, "published");
}

/** Archive a draft or published event. Archived events are read-only and cannot be reopened. */
export async function archiveOrgEvent(ctx: OrgEventWriteContext, eventId: string): Promise<OrgEventRow> {
  return transitionOrgEvent(ctx, eventId, "archived");
}

/**
 * Publish or archive one event.
 *
 * An ordinary event takes the one-row path (`transitionOneRow`): the transaction locks exactly one
 * row, the event itself (FOR UPDATE in `lockOrgEvent`), and writes no other table. Writers that
 * refuse archived events hold that row FOR SHARE after locking their own row (shelter, assignment,
 * rental, profile), so the only shared lock is the event row and no lock cycle can form
 * (playa-0i3qp.11.2.33). `event-writes-lock-scope.test.ts` pins that path.
 *
 * The event a lifecycle-owned camp-year mapping targets goes through the camp-year lifecycle instead
 * (`transitionLifecycleYearEvent`), which takes the lifecycle's org-first order and re-syncs the
 * year's mapping in the same transaction (playa-0i3qp.11.5.6). The target check is read without a
 * lock, so the one-row path re-reads it under the event lock; the lifecycle locks the event before
 * it maps one, so the re-read is current. A changed answer rolls the one-row attempt back and reruns
 * the transition on the other path, once.
 */
async function transitionOrgEvent(
  ctx: OrgEventWriteContext,
  eventId: string,
  to: Exclude<EventStatus, "draft">,
): Promise<OrgEventRow> {
  assertEventIdShape(eventId);
  const result = await withWriteErrors(undefined, async () => {
    for (let attempt = 0; attempt < TARGET_ATTEMPTS; attempt += 1) {
      const year = await lifecycleTargetYear(dbAdmin, ctx.orgId, eventId);
      const outcome =
        year === null
          ? await transitionUnlessLifecycleTarget(ctx, eventId, to)
          : (
              await transitionLifecycleYearEvent(
                ctx.orgId,
                year,
                eventId,
                (tx) => transitionOneRow(tx, ctx, eventId, to),
                {
                  archives: to === "archived",
                  importRefusal: (message) => new ConflictError(message),
                },
              )
            )?.value;
      if (outcome) return outcome;
    }
    throw new ConflictError("The event's camp year changed while it was being updated. Try again.");
  });
  if (result.changed) logEventWrite(ctx, eventId, to === "published" ? "publish" : "archive", ["status"]);
  return result.row;
}

/** One rerun after a stale lifecycle-target read; a second change in between is a conflict. */
const TARGET_ATTEMPTS = 2;

/** The one-row path, or undefined (rolled back) when the event became a lifecycle target meanwhile. */
async function transitionUnlessLifecycleTarget(
  ctx: OrgEventWriteContext,
  eventId: string,
  to: Exclude<EventStatus, "draft">,
): Promise<TransitionResult | undefined> {
  try {
    return await dbAdmin.transaction(async (tx) => {
      const result = await transitionOneRow(tx, ctx, eventId, to);
      if ((await lifecycleTargetYear(tx, ctx.orgId, eventId)) !== null) throw staleTarget;
      return result;
    });
  } catch (err) {
    if (err === staleTarget) return undefined;
    throw err;
  }
}

const staleTarget = new Error("EVENT_BECAME_LIFECYCLE_TARGET");

interface TransitionResult {
  row: OrgEventRow;
  changed: boolean;
}

/** Lock the event, check the transition, and write the new status. Locks and writes only `events`. */
async function transitionOneRow(
  tx: Tx,
  ctx: OrgEventWriteContext,
  eventId: string,
  to: Exclude<EventStatus, "draft">,
): Promise<TransitionResult> {
  const row = await lockOrgEvent(tx, ctx.orgId, eventId);
  const from = toEventStatus(row);
  if (!isEventStatusTransitionAllowed(from, to)) {
    throw new ConflictError(`A ${from} event cannot be ${to}.`);
  }
  if (from === to) return { row, changed: false };

  // Validate the row as it would be published, so missing dates or timezone get a field-level
  // ValidationError rather than the events_published_metadata_check failure. Archiving only
  // closes an event, so a migrated row is not blocked by fields it can no longer change.
  if (to === "published") parseConfiguration({ ...toConfigurationInput(row), status: to });

  const stamp = to === "published" ? { publishedAt: sql`now()` } : { archivedAt: sql`now()` };
  const [updated] = await tx
    .update(events)
    .set({ status: to, ...stamp, updatedAt: sql`now()` })
    .where(and(scope(ctx.orgId, eventId), eq(events.status, from)))
    .returning();
  if (!updated) throw new ConflictError("The event changed while it was being updated. Try again.");
  return { row: updated, changed: true };
}

/**
 * The camp year whose lifecycle-owned mapping targets this event, or null. A plain read: it takes no
 * row lock, so callers re-check it under the lock they act on.
 */
async function lifecycleTargetYear(db: Pick<Tx, "select">, orgId: string, eventId: string): Promise<number | null> {
  const [row] = await db
    .select({ year: eventMigrationMappings.sourceKey })
    .from(eventMigrationMappings)
    .where(
      and(
        eq(eventMigrationMappings.sourceTable, "camp_years"),
        eq(eventMigrationMappings.orgId, orgId),
        eq(eventMigrationMappings.targetEventId, eventId),
        eq(eventMigrationMappings.owner, "lifecycle"),
      ),
    )
    .limit(1);
  return row ? Number(row.year) : null;
}

function scope(orgId: string, eventId: string) {
  return and(eq(events.orgId, orgId), eq(events.id, eventId));
}

const eventIdSchema = z.uuid();

/**
 * A malformed event id names no event: it is a NotFoundError like an unknown or foreign one
 * (ADR-132), checked before any query so Postgres never sees it (22P02 would be a 500).
 */
function assertEventIdShape(eventId: string): void {
  if (!eventIdSchema.safeParse(eventId).success) throw new NotFoundError("Event", eventId);
}

/** Lock one org-owned event. Another org's event id is indistinguishable from a missing one. */
async function lockOrgEvent(tx: Tx, orgId: string, eventId: string): Promise<OrgEventRow> {
  assertEventIdShape(eventId);
  const [row] = await tx.select().from(events).where(scope(orgId, eventId)).limit(1).for("update");
  if (!row) throw new NotFoundError("Event", eventId);
  return row;
}

function parseConfiguration(input: Record<string, unknown>): EventConfiguration {
  const result = eventConfigurationSchema.safeParse(input);
  if (result.success) return result.data;

  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".") || "event";
    fields[key] ??= issue.message;
  }
  const first = result.error.issues[0]?.message ?? "Invalid event configuration";
  throw new ValidationError(first, fields);
}

/**
 * The stored row as the contract would normalize it. The timezone check canonicalizes zone names
 * (`Asia/Kolkata` -> `Asia/Calcutta`, `Etc/UTC` -> `UTC`), so comparing the parsed patch with the
 * raw row would report an untouched timezone as changed and lock every edit to a published event.
 * A stored row the contract rejects is compared as stored; the merged write still has to pass.
 */
function normalizedBaseline(current: Record<ConfigurationKey, unknown>): Record<ConfigurationKey, unknown> {
  const parsed = eventConfigurationSchema.safeParse(current);
  return parsed.success ? parsed.data : current;
}

/**
 * The patch without keys whose value is `undefined`. Spread as-is, `{ capacity: undefined }` would
 * hide the stored value and the contract would fill its creation default (no capacity, open
 * registration). An explicit `null` is kept: that is how a caller clears a field.
 */
function definedEntries(patch: UpdateOrgEventPatch): Partial<Record<ConfigurationKey, unknown>> {
  return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
}

function withCanonicalSource(config: EventConfiguration): EventConfiguration {
  return config.sourceEventId === null ? config : { ...config, sourceEventId: config.sourceEventId.toLowerCase() };
}

/**
 * The source event a patch asks for, or null when it names none. Checked against the contract
 * here because the id goes into the lock query before the merged row is parsed: a non-UUID would
 * reach Postgres as a 22P02 (500) instead of a field error.
 */
function requestedSource(patch: UpdateOrgEventPatch): string | null {
  if (patch.sourceEventId === undefined) return null;
  const parsed = eventConfigurationSchema.shape.sourceEventId.safeParse(patch.sourceEventId);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid source event";
    throw new ValidationError(message, { sourceEventId: message });
  }
  return parsed.data;
}

/**
 * Lock the event, and the source event a patch names, in one statement ordered by id. The FK check
 * on source_event_id takes KEY SHARE on the source; taken after the event's own FOR UPDATE, two
 * edits pointing A at B and B at A each wait on the other (40P01). Locking both rows FOR UPDATE in
 * id order means the FK finds its lock already held and no two writers take them in opposite order.
 */
/**
 * A re-date's events, locked before any other event lock, in ascending id order (Copilot 4532112973):
 * this event and its requested source FOR UPDATE, and the event that will own the year it leaves
 * (E2) FOR SHARE, as `linkYearDates` takes it. Writers that lock several events (a source edit,
 * promoteToActive, assertEventsWritable) take them in one id-ordered statement without the org
 * lock, so a re-date holding this event while it waits for a lower-id E2 closed a cycle with them.
 * The org lock this transaction holds keeps every event's year fixed, so the set read here is the
 * set the links use. The new year's owner can only be this event.
 */
async function lockRedateEventsInIdOrder(
  tx: Tx,
  orgId: string,
  eventId: string,
  startDate: string | null | undefined,
  sourceEventId: string | null,
): Promise<void> {
  assertEventIdShape(eventId);
  const [current] = await tx.select({ startDate: events.startDate }).from(events).where(scope(orgId, eventId)).limit(1);
  if (!current) return;
  const fromYear = startYear(current.startDate);
  const toYear = startYear(startDate ?? null);
  const exclusive = new Set(
    eventIdsInLockOrder([
      eventId,
      ...(sourceEventId && eventIdSchema.safeParse(sourceEventId).success ? [sourceEventId] : []),
    ]),
  );
  const shared = new Set<string>();
  if (fromYear !== null && fromYear !== toYear) {
    const others = await tx
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.orgId, orgId), eventInYear(fromYear), ne(events.id, eventId)))
      .limit(2);
    const [owner] = others;
    if (others.length === 1 && owner && !exclusive.has(owner.id.toLowerCase())) shared.add(owner.id);
  }
  for (const id of eventIdsInLockOrder([...exclusive, ...shared])) {
    await tx
      .select({ id: events.id })
      .from(events)
      .where(scope(orgId, id))
      .for(exclusive.has(id) ? "update" : "share");
  }
}

async function lockEventAndSource(
  tx: Tx,
  orgId: string,
  eventId: string,
  sourceEventId: string | null,
): Promise<{ row: OrgEventRow; sourceFound: boolean }> {
  assertEventIdShape(eventId);
  if (sourceEventId === null || sameUuid(sourceEventId, eventId)) {
    return { row: await lockOrgEvent(tx, orgId, eventId), sourceFound: false };
  }
  const rows = await tx
    .select()
    .from(events)
    .where(and(eq(events.orgId, orgId), inArray(events.id, [eventId, sourceEventId])))
    .orderBy(asc(events.id))
    .for("update");
  const row = rows.find((candidate) => sameUuid(candidate.id, eventId));
  if (!row) throw new NotFoundError("Event", eventId);
  return { row, sourceFound: rows.some((candidate) => sameUuid(candidate.id, sourceEventId)) };
}

/**
 * A source event must be another event of the same org. The composite FK and the not-self check
 * enforce this too, but as a 500; these name the field.
 */
function assertUpdateSource(eventId: string, sourceEventId: string | null, sourceFound: boolean): void {
  if (sourceEventId === null) return;
  if (sameUuid(sourceEventId, eventId)) {
    throw new ValidationError("An event cannot be its own source", { sourceEventId: "Choose a different event" });
  }
  if (!sourceFound) {
    throw new ValidationError("Source event not found", { sourceEventId: "Choose an event from this organization" });
  }
}

/** On create the new row is not visible to anyone yet, so KEY SHARE (the FK's own lock) cannot invert. */
async function assertCreateSourceInOrg(tx: Tx, orgId: string, sourceEventId: string | null) {
  if (sourceEventId === null) return;
  const [source] = await tx
    .select({ id: events.id })
    .from(events)
    .where(scope(orgId, sourceEventId))
    .limit(1)
    .for("key share");
  if (!source) {
    throw new ValidationError("Source event not found", { sourceEventId: "Choose an event from this organization" });
  }
}

function assertFixedFieldsUnchanged(
  status: EventStatus,
  before: Record<ConfigurationKey, unknown>,
  next: EventConfiguration,
): void {
  if (status === "draft") return;
  const fields: Record<string, string> = {};
  if (next.slug !== before.slug) fields.slug = "The event URL cannot change after the event is published";
  for (const key of DRAFT_ONLY_KEYS) {
    if (next[key] !== before[key]) fields[key] = "Dates and timezone can only change while the event is a draft";
  }
  const [first] = Object.values(fields);
  if (first) throw new ValidationError(first, fields);
}

type ConfigurationKey = (typeof CONFIGURATION_KEYS)[number];

function changedConfigurationKeys(
  before: Record<ConfigurationKey, unknown>,
  next: EventConfiguration,
): ConfigurationKey[] {
  return CONFIGURATION_KEYS.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(next[key]));
}

/**
 * One structured log line per committed state-changing write: who changed which event and
 * which fields, never the values. Logged after the transaction, so a rollback logs nothing.
 *
 * TODO(playa-0i3qp.3): replace with a durable `event_audit_logs` table (org-scoped, admin-only
 * RLS). profile_edit_logs is per-member history that members may see, so org-level event
 * changes must not be written there.
 */
function logEventWrite(
  ctx: OrgEventWriteContext,
  eventId: string,
  action: "create" | "update" | "publish" | "archive",
  changedFields: readonly string[],
): void {
  logInfo(`Event ${action}`, {
    action: `events.${action}`,
    extra: { orgId: ctx.orgId, eventId, actorProfileId: ctx.actorProfileId, changedFields: [...changedFields] },
  });
}

function startYear(startDate: string | null): number | null {
  return startDate ? Number(startDate.slice(0, 4)) : null;
}

/**
 * A year's owner took its unlinked important dates (linkYearDates). Logged after commit, so an
 * admin who finds rolled-over dates on an event can see where they came from. The owner can be
 * another event than the one written: a start-year change links the year it left too.
 */
function logLinkedDates(ctx: OrgEventWriteContext, links: readonly LinkedYearDates[]): void {
  for (const { eventId, year, linked } of links) {
    if (linked === 0 || eventId === null) continue;
    logInfo("Important dates linked to event", {
      action: "events.link_year_dates",
      extra: { orgId: ctx.orgId, eventId, actorProfileId: ctx.actorProfileId, year, linked },
    });
  }
}

async function withWriteErrors<T>(slug: string | undefined, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    // A lock cycle the ordering above does not cover (another writer's locks) is safe to retry.
    if (isDeadlockDetected(err)) {
      throw new ConflictError("The event is being changed by another request. Try again.");
    }
    // events_org_slug_key is the authoritative guard; a concurrent create can pass any pre-check.
    if (isUniqueViolation(err)) {
      throw new ConflictError(slug ? `An event with the URL "${slug}" already exists.` : "That event already exists.");
    }
    throw err;
  }
}

function toEventStatus(row: OrgEventRow): EventStatus {
  const { status } = row;
  if (status === "draft" || status === "published" || status === "archived") return status;
  throw new Error(`Event ${row.id} has unknown status "${status}"`);
}

/** The stored row in the contract's input shape, so a merge revalidates every field. */
function toConfigurationInput(row: OrgEventRow): Record<ConfigurationKey, unknown> {
  return {
    slug: row.slug,
    name: row.name,
    description: row.description,
    location: row.location,
    status: row.status,
    startDate: row.startDate,
    endDate: row.endDate,
    timezone: row.timezone,
    registrationMode: row.registrationMode,
    registrationOpensAt: toIsoTimestamp(row.registrationOpensAt),
    registrationClosesAt: toIsoTimestamp(row.registrationClosesAt),
    capacity: row.capacity,
    preset: row.preset,
    featureOverrides: row.featureOverrides,
    referenceSource: row.referenceSource,
    referenceId: row.referenceId,
    sourceEventId: row.sourceEventId,
  };
}

/**
 * Postgres returns timestamptz text as `2027-08-01 07:00:00+00`, which the contract's ISO
 * datetime check rejects. Normalize it so an unrelated edit does not fail on a stored window.
 */
function toIsoTimestamp(value: string | null): string | null {
  if (value === null) return null;
  return value.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
}
