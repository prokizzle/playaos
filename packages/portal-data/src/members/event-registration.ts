/**
 * Volunteer self-registration for published events (playa-0i3qp.4).
 *
 * A signed-in volunteer (one org profile) sees the org's published and archived events, never a
 * draft, and registers for, cancels and re-registers for one event at a time. Registration only
 * writes the caller's own `event_participations` row for that event: it never changes
 * `profiles.role` or `profiles.status` and never touches another event.
 *
 * Every write runs in one transaction and takes locks in the global order shared with organizer
 * decisions and shift sign-up (playa-0i3qp.39/.40/.5):
 *
 *   organizations FOR KEY SHARE -> profiles FOR UPDATE -> lockMemberYear -> events (register: FOR
 *   UPDATE, cancel: FOR SHARE)
 *   -> event_participations FOR NO KEY UPDATE -> shifts by id -> shift_signups
 *
 * - Register and cancel take the same locks: the org row FOR KEY SHARE, the caller's profiles
 *   row, `lockMemberYear` when the event is a year's main event, the event row (FOR UPDATE to
 *   register, FOR SHARE to cancel), then
 *   the participation row FOR NO KEY UPDATE. The event lock makes capacity safe (two volunteers
 *   taking the last seat serialize on it, as do organizer confirms in
 *   `decideEventParticipation`), and it makes a cancel wait for, or block, a concurrent archive,
 *   so no participant write lands on an archived event. After a cancel the participation is
 *   released through `releaseEventShiftSeats`, which locks shifts and then shift_signups.
 * - The org row comes first because creating a participation inserts a row whose org_id foreign
 *   key takes FOR KEY SHARE on it. Organizer decisions and admin member edits hold the org row
 *   FOR UPDATE and then wait for the member's profiles row; taking the key share up front makes a
 *   registration wait for them before it holds the profile, instead of a lock cycle. KEY SHARE
 *   does not conflict with itself, so registrations do not serialize on it.
 *
 * The participation lock is NO KEY UPDATE, not FOR UPDATE: a shift signup insert takes an
 * implicit FOR KEY SHARE on the participation through its foreign key, which NO KEY UPDATE does
 * not conflict with, while it still blocks the explicit FOR SHARE shift sign-up takes.
 */

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, events, organizations, profiles } from "@playa-os/db/schema";
import { isDeadlockDetected } from "@playa-os/portal-infra/db/errors";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { lockMemberYear } from "../participation/mirror";
import { mainEventYear, writeParticipation } from "../participation/write";
import { releaseEventShiftSeats } from "../shifts/release-event-seats";
import { countConfirmedParticipations } from "./event-participation-status";

export type EventParticipationStatus = typeof eventParticipations.$inferSelect.status;

/** Statuses that hold a registration: a volunteer can cancel from them and complete the checklist. */
export const ACTIVE_REGISTRATION_STATUSES = [
  "pending",
  "confirmed",
  "waitlisted",
] as const satisfies readonly EventParticipationStatus[];
export type ActiveRegistrationStatus = (typeof ACTIVE_REGISTRATION_STATUSES)[number];

/**
 * Statuses where registering again is a no-op that returns the current status. `legacy_unknown`
 * is backfilled history of someone already on the event, so it is left as it is too.
 */
const ALREADY_REGISTERED: ReadonlySet<EventParticipationStatus> = new Set([
  ...ACTIVE_REGISTRATION_STATUSES,
  "legacy_unknown",
]);

/** Event statuses a participant can see. Drafts are invisible, even by direct id (404). */
const PARTICIPANT_EVENT_STATUSES = ["published", "archived"] as const;

export type RegistrationWindowState = "not_yet_open" | "open" | "closed";

/**
 * What a self-registration would do right now:
 * - `confirm`: open registration with a free seat (or no capacity)
 * - `waitlist`: open registration, but every seat is confirmed
 * - `request`: approval registration; an organizer decides
 * - `invite_only` / `not_yet_open` / `closed` / `archived`: self-registration is not possible
 */
export type RegistrationOutcome =
  | "confirm"
  | "waitlist"
  | "request"
  | "invite_only"
  | "not_yet_open"
  | "closed"
  | "archived";

export interface RegistrationRules {
  status: string;
  registrationMode: string;
  capacity: number | null;
  windowState: RegistrationWindowState;
}

/** The outcome of a self-registration under the event's rules and its current confirmed count. */
export function registrationOutcome(rules: RegistrationRules, confirmedCount: number): RegistrationOutcome {
  if (rules.status === "archived") return "archived";
  if (rules.registrationMode === "invite_only") return "invite_only";
  if (rules.windowState !== "open") return rules.windowState;
  if (rules.registrationMode === "approval") return "request";
  return rules.capacity !== null && confirmedCount >= rules.capacity ? "waitlist" : "confirm";
}

/**
 * The registration window, evaluated with database time so every server agrees.
 * Null bounds leave that side open.
 */
const windowStateColumn = sql<RegistrationWindowState>`case
  when ${events.registrationOpensAt} is not null and now() < ${events.registrationOpensAt} then 'not_yet_open'
  when ${events.registrationClosesAt} is not null and now() > ${events.registrationClosesAt} then 'closed'
  else 'open' end`;

const eventSummaryColumns = {
  id: events.id,
  slug: events.slug,
  name: events.name,
  description: events.description,
  location: events.location,
  status: events.status,
  startDate: events.startDate,
  endDate: events.endDate,
  timezone: events.timezone,
  registrationMode: events.registrationMode,
  registrationOpensAt: events.registrationOpensAt,
  registrationClosesAt: events.registrationClosesAt,
  capacity: events.capacity,
  windowState: windowStateColumn,
};

export interface RegisterableEventSummary extends RegistrationRules {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
  timezone: string | null;
  registrationOpensAt: string | null;
  registrationClosesAt: string | null;
  /** The viewer's own participation status, or null when they have none. */
  participationStatus: EventParticipationStatus | null;
}

export interface RegisterableEventDetail extends RegisterableEventSummary {
  confirmedCount: number;
  /** What registering now would do (ignores the viewer's own status). */
  outcome: RegistrationOutcome;
}

export interface EventRegistrationTarget {
  orgId: string;
  profileId: string;
  eventId: string;
}

export interface EventRegistrationResult {
  participationId: string;
  status: EventParticipationStatus;
  /** False when the call was an idempotent no-op (duplicate submission). */
  changed: boolean;
}

const eventIdSchema = z.string().uuid();

/** A malformed id names no event: 404, not a Postgres 22P02. */
function assertEventId(eventId: string): void {
  if (!eventIdSchema.safeParse(eventId).success) throw new NotFoundError("Event", eventId);
}

function ownParticipationJoin(orgId: string, profileId: string) {
  return and(
    eq(eventParticipations.orgId, orgId),
    eq(eventParticipations.eventId, events.id),
    eq(eventParticipations.profileId, profileId),
  );
}

/** Published and archived events of one org, each with the viewer's own participation status. */
export async function listRegisterableEvents(orgId: string, profileId: string): Promise<RegisterableEventSummary[]> {
  const rows = await dbAdmin
    .select({ ...eventSummaryColumns, participationStatus: eventParticipations.status })
    .from(events)
    .leftJoin(eventParticipations, ownParticipationJoin(orgId, profileId))
    .where(and(eq(events.orgId, orgId), inArray(events.status, [...PARTICIPANT_EVENT_STATUSES])))
    .orderBy(asc(events.startDate), asc(events.name), asc(events.id));
  return rows.map((row) => ({ ...row, participationStatus: row.participationStatus ?? null }));
}

/** One published or archived event. Draft, unknown and other-org events all read as 404. */
export async function getRegisterableEvent(
  orgId: string,
  profileId: string,
  eventId: string,
): Promise<RegisterableEventDetail> {
  assertEventId(eventId);
  const [row] = await dbAdmin
    .select({ ...eventSummaryColumns, participationStatus: eventParticipations.status })
    .from(events)
    .leftJoin(eventParticipations, ownParticipationJoin(orgId, profileId))
    .where(
      and(eq(events.orgId, orgId), eq(events.id, eventId), inArray(events.status, [...PARTICIPANT_EVENT_STATUSES])),
    )
    .limit(1);
  if (!row) throw new NotFoundError("Event", eventId);
  const confirmedCount = await countConfirmedParticipations(dbAdmin, orgId, eventId);
  return {
    ...row,
    participationStatus: row.participationStatus ?? null,
    confirmedCount,
    outcome: registrationOutcome(row, confirmedCount),
  };
}

/**
 * Register the caller for one event. Open mode confirms (or waitlists when every seat is
 * confirmed), approval mode leaves the registration pending for an organizer, and invite-only
 * events take no self-registration. A cancelled registration comes back under the same rules;
 * one an organizer declined cannot. Registering while already registered returns the current
 * status unchanged.
 */
export async function registerForEvent(target: EventRegistrationTarget): Promise<EventRegistrationResult> {
  assertEventId(target.eventId);
  return withRegistrationErrors(() =>
    dbAdmin.transaction(async (tx) => {
      const { event, participation } = await lockRegistration(tx, target, "update");
      if (participation && ALREADY_REGISTERED.has(participation.status)) {
        return { participationId: participation.id, status: participation.status, changed: false };
      }
      if (participation?.status === "declined") {
        throw new ConflictError("An organizer declined this registration. Contact the organizers to rejoin.");
      }

      const confirmed =
        event.capacity === null ? 0 : await countConfirmedParticipations(tx, target.orgId, target.eventId);
      const status = statusForOutcome(registrationOutcome(event, confirmed));

      if (participation) {
        await transitionParticipation(tx, target, participation.id, participation.status, status);
        return { participationId: participation.id, status, changed: true };
      }
      const participationId = await createParticipation(tx, target, status);
      return { participationId, status, changed: true };
    }),
  );
}

/**
 * Cancel the caller's registration. The row is kept with status `cancelled`, never deleted:
 * checklist completions cascade on participation delete, so deleting would erase that history.
 * Cancelling twice is a no-op.
 */
export async function cancelEventRegistration(target: EventRegistrationTarget): Promise<EventRegistrationResult> {
  assertEventId(target.eventId);
  return withRegistrationErrors(() =>
    dbAdmin.transaction(async (tx) => {
      const { participation } = await lockRegistration(tx, target, "share");
      if (!participation) throw new NotFoundError("Event registration");
      if (participation.status === "cancelled") {
        return { participationId: participation.id, status: participation.status, changed: false };
      }
      if (!isActiveRegistration(participation.status)) {
        throw new ConflictError(`A ${participation.status} registration cannot be cancelled.`);
      }
      await transitionParticipation(tx, target, participation.id, participation.status, "cancelled");
      await releaseEventShiftSeats(tx, {
        orgId: target.orgId,
        eventId: target.eventId,
        profileId: target.profileId,
      });
      return { participationId: participation.id, status: "cancelled", changed: true };
    }),
  );
}

export function isActiveRegistration(status: EventParticipationStatus): status is ActiveRegistrationStatus {
  return (ACTIVE_REGISTRATION_STATUSES as readonly string[]).includes(status);
}

function statusForOutcome(outcome: RegistrationOutcome): ActiveRegistrationStatus {
  switch (outcome) {
    case "confirm":
      return "confirmed";
    case "waitlist":
      return "waitlisted";
    case "request":
      return "pending";
    case "invite_only":
      throw new ValidationError("This event is invite-only. Ask an organizer for an invitation.");
    case "not_yet_open":
      throw new ValidationError("Registration for this event has not opened yet.");
    case "closed":
      throw new ValidationError("Registration for this event has closed.");
    case "archived":
      throw new ConflictError("This event is archived and read-only.");
  }
}

interface LockedRegistration {
  event: RegistrationRules;
  participation: { id: string; status: EventParticipationStatus } | undefined;
}

/**
 * Take the registration locks in the global order and return the event and locked participation.
 * Register locks the event row FOR UPDATE, because a registration may take a seat and concurrent
 * registrations must count capacity one at a time. Cancel only needs the row not to be archived
 * under it: FOR SHARE blocks a concurrent archive (FOR UPDATE) without serializing cancels.
 */
async function lockRegistration(
  tx: Tx,
  target: EventRegistrationTarget,
  eventLock: "update" | "share",
): Promise<LockedRegistration> {
  const { orgId, profileId, eventId } = target;
  const [org] = await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1)
    .for("key share");
  if (!org) throw new NotFoundError("Organization", orgId);

  const [profile] = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)))
    .limit(1)
    .for("update");
  if (!profile) throw new NotFoundError("Profile", profileId);

  const year = await mainEventYear(tx, orgId, eventId);
  if (year !== null) await lockMemberYear(tx, { orgId, profileId, year });

  const [event] = await tx
    .select({
      status: events.status,
      registrationMode: events.registrationMode,
      capacity: events.capacity,
      windowState: windowStateColumn,
    })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)))
    .limit(1)
    .for(eventLock);
  if (!event || event.status === "draft") throw new NotFoundError("Event", eventId);
  if (event.status === "archived") throw new ConflictError("This event is archived and read-only.");

  const [participation] = await tx
    .select({ id: eventParticipations.id, status: eventParticipations.status })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, profileId),
      ),
    )
    .limit(1)
    .for("no key update");
  return { event, participation };
}

/**
 * A new participation goes through the shared writer, so a year's main event keeps its annual
 * mirror consistent. The writer creates confirmed or pending rows; a waitlisted one is created
 * pending and moved on in the same transaction.
 */
async function createParticipation(
  tx: Tx,
  target: EventRegistrationTarget,
  status: ActiveRegistrationStatus,
): Promise<string> {
  const { orgId, profileId, eventId } = target;
  const written = await writeParticipation(
    tx,
    { orgId, profileId, scope: { eventId } },
    {},
    { create: status === "confirmed" ? "approved" : "pending" },
  );
  if (written.event.status !== "written" || !written.event.created) {
    throw new ConflictError("This registration changed while it was being saved. Try again.");
  }
  const { participationId } = written.event;
  if (status === "waitlisted") await transitionParticipation(tx, target, participationId, "pending", "waitlisted");
  return participationId;
}

/** A guarded status change: it only applies while the row still has the status we read. */
async function transitionParticipation(
  tx: Tx,
  target: EventRegistrationTarget,
  participationId: string,
  from: EventParticipationStatus,
  to: EventParticipationStatus,
): Promise<void> {
  const updated = await tx
    .update(eventParticipations)
    .set({ status: to })
    .where(
      and(
        eq(eventParticipations.orgId, target.orgId),
        eq(eventParticipations.eventId, target.eventId),
        eq(eventParticipations.id, participationId),
        eq(eventParticipations.status, from),
      ),
    )
    .returning({ id: eventParticipations.id });
  if (updated.length === 0) {
    throw new ConflictError("This registration changed while it was being saved. Try again.");
  }
}

async function withRegistrationErrors<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (err) {
    // A lock cycle with a writer outside the shared order is safe to retry.
    if (isDeadlockDetected(err)) {
      throw new ConflictError("This event is being changed by another request. Try again.");
    }
    throw err;
  }
}
