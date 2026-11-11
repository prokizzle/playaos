/* biome-ignore-all lint/suspicious/noConsole: CLI seed helper - console is the primary interface */

/**
 * Give the E2E org its year's main event through the real code paths (playa-0i3qp.11.5.19):
 * the camp-year lifecycle mints and links the event, `updateOrgEvent` dates it, a re-sync publishes
 * it, and `writeParticipation` writes each member's participation plus the annual mirror row.
 *
 * A direct `camp_years` / `member_camp_years` insert leaves the org annual-only: no event, so the
 * request event scope falls back to the year and the member gate never sees a participation.
 *
 * The portal-data and db modules are imported only after the caller's DATABASE_URL passed
 * `assertLocalUrl`, so nothing here can open a connection to a non-local database.
 */

import type { Tx } from "@playa-os/db";

import { assertLocalUrl } from "./annual-mirror-seed";

/** Fixed festival dates and timezone for the seeded event; any valid pair publishes it. */
const EVENT_TIMEZONE = "America/Los_Angeles";
const eventDates = (year: number) => ({ startDate: `${year}-08-24`, endDate: `${year}-09-01` });

export interface MainEventSeedInput {
  databaseUrl: string;
  orgId: string;
  year: number;
  /** The actor recorded on the event edit; the org owner. */
  ownerProfileId: string;
  /** Profiles to mark attending on the main event, keyed by a label for the log. */
  profiles: Record<string, string>;
}

export async function seedMainEvent(input: MainEventSeedInput): Promise<{ eventId: string }> {
  assertLocalUrl(input.databaseUrl, "DATABASE_URL");
  const eventId = await ensurePublishedMainEvent(input);
  await seedParticipations(input, eventId);
  return { eventId };
}

async function ensurePublishedMainEvent(input: MainEventSeedInput): Promise<string> {
  const { orgId, year, ownerProfileId } = input;
  const { activateCampYear, resyncCampYear, startCampYear } = await import(
    "@playa-os/portal-data/settings/camp-year-lifecycle"
  );
  const { updateOrgEvent } = await import("@playa-os/portal-data/org/event-writes");

  const started = await startOrActivate(orgId, year, { startCampYear, activateCampYear });
  const { eventId, blocker } = started.event;
  if (!eventId) throw new Error(`Camp year ${year} has no main event: ${blocker ?? "unknown blocker"}`);
  console.log(`  - camp_years ${year} active, main event ${eventId} (${started.event.link})`);

  if (started.event.publication === "published") {
    await assertSeededSchedule(orgId, eventId, year);
    return eventId;
  }
  await updateOrgEvent({ orgId, actorProfileId: ownerProfileId }, eventId, {
    ...eventDates(year),
    timezone: EVENT_TIMEZONE,
  });
  // An active year's sync publishes a draft that now has dates and a timezone.
  const resynced = await resyncCampYear(orgId, year);
  if (resynced.event.publication !== "published") {
    throw new Error(`Main event ${eventId} did not publish: ${resynced.event.blocker ?? "unknown blocker"}`);
  }
  console.log(`  - main event ${eventId} dated and published`);
  return eventId;
}

const RESET_GUIDANCE = "reset it with `supabase db reset` and rerun the seed.";

/** A published main event from an earlier run must carry the dates and timezone this seed writes. */
async function assertSeededSchedule(orgId: string, eventId: string, year: number): Promise<void> {
  const { dbAdmin } = await import("@playa-os/db/client");
  const { events } = await import("@playa-os/db/schema");
  const { and, eq } = await import("drizzle-orm");
  const [event] = await dbAdmin
    .select({ startDate: events.startDate, endDate: events.endDate, timezone: events.timezone })
    .from(events)
    .where(and(eq(events.orgId, orgId), eq(events.id, eventId)));
  const expected = { ...eventDates(year), timezone: EVENT_TIMEZONE };
  const actual = { startDate: event?.startDate, endDate: event?.endDate, timezone: event?.timezone };
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Main event ${eventId} is published with ${JSON.stringify(actual)}, not the seeded ${JSON.stringify(expected)}. ` +
        `The local stack holds an earlier event: ${RESET_GUIDANCE}`,
    );
  }
}

type Lifecycle = Pick<
  typeof import("@playa-os/portal-data/settings/camp-year-lifecycle"),
  "startCampYear" | "activateCampYear"
>;

/**
 * A fresh org (no camp years) starts the requested year. A rerun, where the requested year exists
 * and no other year is active, activates it (a no-op re-sync when it is already active). Anything
 * else is a local stack from another run, so the seed fails with reset guidance.
 */
async function startOrActivate(orgId: string, year: number, lifecycle: Lifecycle) {
  const { dbAdmin } = await import("@playa-os/db/client");
  const { campYears } = await import("@playa-os/db/schema");
  const { eq } = await import("drizzle-orm");
  const years = await dbAdmin
    .select({ year: campYears.year, status: campYears.status })
    .from(campYears)
    .where(eq(campYears.orgId, orgId));
  if (years.length === 0) return lifecycle.startCampYear(orgId, year);

  const requested = years.find((row) => row.year === year);
  const active = years.find((row) => row.status === "active");
  if (active && active.year !== year) {
    throw new Error(`Camp year ${active.year} is active for the E2E org, not ${year}: ${RESET_GUIDANCE}`);
  }
  if (!requested) {
    throw new Error(`The E2E org has camp years but not ${year}: ${RESET_GUIDANCE}`);
  }
  if (requested.status === "finalized") {
    throw new Error(`Camp year ${year} is finalized for the E2E org: ${RESET_GUIDANCE}`);
  }
  try {
    return await lifecycle.activateCampYear(orgId, year);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Cannot activate camp year ${year} for the E2E org (${message}): ${RESET_GUIDANCE}`);
  }
}

async function seedParticipations(input: MainEventSeedInput, eventId: string): Promise<void> {
  const { orgId, year, profiles } = input;
  const { dbAdmin } = await import("@playa-os/db/client");
  const { writeParticipation } = await import("@playa-os/portal-data/participation/write");
  for (const [label, profileId] of Object.entries(profiles)) {
    await dbAdmin.transaction(async (tx) => {
      const result = await writeParticipation(
        tx,
        { orgId, profileId, scope: { eventId } },
        { attendanceResponse: "attending", transportMode: "personal_vehicle", shelterWizardDone: true },
        { create: "approved" },
      );
      if (result.annualYear !== year) {
        throw new Error(`${label}: participation on ${eventId} wrote no ${year} annual row (got ${result.annualYear})`);
      }
      // `create: "approved"` sets the status only on a new participation; an existing row keeps its own.
      const status = await participationStatus(tx, { orgId, eventId, profileId });
      if (status !== "confirmed") {
        throw new Error(
          `${label}: participation on ${eventId} is ${status ?? "missing"}, not confirmed. ` +
            `The local stack holds an earlier participation: ${RESET_GUIDANCE}`,
        );
      }
    });
    console.log(`  - ${label.padEnd(7)} attending ${year} (event ${eventId})`);
  }
}

async function participationStatus(
  tx: Tx,
  ids: { orgId: string; eventId: string; profileId: string },
): Promise<string | undefined> {
  const { eventParticipations } = await import("@playa-os/db/schema");
  const { and, eq } = await import("drizzle-orm");
  const [row] = await tx
    .select({ status: eventParticipations.status })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, ids.orgId),
        eq(eventParticipations.eventId, ids.eventId),
        eq(eventParticipations.profileId, ids.profileId),
      ),
    );
  return row?.status;
}
