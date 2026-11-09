import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { events } from "@playa-os/db/schema";
import { isDeadlockDetected, isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import {
  ConflictError,
  EventReadOnlyError,
  NotFoundError,
  ValidationError,
} from "@playa-os/portal-infra/errors/errors";
import { logInfo } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import {
  type EventConfiguration,
  type EventStatus,
  eventConfigurationSchema,
  isEventStatusTransitionAllowed,
} from "../contracts/events";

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
      await assertCreateSourceInOrg(tx, ctx.orgId, config.sourceEventId);
      const [row] = await tx
        .insert(events)
        .values({ ...config, orgId: ctx.orgId })
        .returning();
      if (!row) throw new Error("Event insert returned no row");
      return row;
    }),
  );
  const setFields = CONFIGURATION_KEYS.filter((key) => key === "status" || key in input);
  logEventWrite(ctx, created.id, "create", setFields);
  return created;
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
      const { row, sourceFound } = await lockEventAndSource(tx, ctx.orgId, eventId, requestedSource(patch));
      const status = toEventStatus(row);
      if (status === "archived") throw new EventReadOnlyError(eventId);

      const current = toConfigurationInput(row);
      const next = withCanonicalSource(parseConfiguration({ ...current, ...definedEntries(patch), status }));
      const before = normalizedBaseline(current);
      assertFixedFieldsUnchanged(status, before, next);

      const changedFields = changedConfigurationKeys(before, next);
      if (changedFields.length === 0) return { row, changedFields };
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
      return { row: updated, changedFields };
    }),
  );
  if (result.changedFields.length > 0) logEventWrite(ctx, eventId, "update", result.changedFields);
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
 * Publish or archive one event. The transaction locks exactly one row, the event itself (FOR UPDATE
 * in `lockOrgEvent`), and touches no other table. Writers that refuse archived events hold that row
 * FOR SHARE after locking their own row (shelter, assignment, rental, profile), so the only shared
 * lock is the event row and no lock cycle can form (playa-0i3qp.11.2.33). Keep it that way:
 * `event-writes-lock-scope.test.ts` fails if this function reaches another table.
 */
async function transitionOrgEvent(
  ctx: OrgEventWriteContext,
  eventId: string,
  to: Exclude<EventStatus, "draft">,
): Promise<OrgEventRow> {
  const result = await withWriteErrors(undefined, () =>
    dbAdmin.transaction(async (tx) => {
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
    }),
  );
  if (result.changed) logEventWrite(ctx, eventId, to === "published" ? "publish" : "archive", ["status"]);
  return result.row;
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

/** UUIDs compare case-insensitively; Postgres returns them lowercase but a caller may not send them so. */
function sameUuid(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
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
