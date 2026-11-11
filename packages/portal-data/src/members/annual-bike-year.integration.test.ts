/**
 * playa-0i3qp.11.39: an annual (event-less) bike reservation for a year that has become an event is
 * refused. Event-less rentals of an event's legacy source year show inside that event, so writing one
 * would add a row to the event without its archived-event check. Years with no event keep working.
 *
 * Runs only against an isolated local Supabase database (`pnpm test:rls`).
 */
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { reserveMemberFleetBike, YEAR_MOVED_TO_EVENT } from "./bikes";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_ARCHIVE_WRITE_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_ARCHIVE_WRITE_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const MIGRATED_YEAR = 2041;
const ANNUAL_YEAR = 2042;
/** A year the backfill moves to an event while a reservation for it is in flight. */
const RACED_YEAR = 2043;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  type: randomUUID(),
  event: randomUUID(),
  racedEvent: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** Resolve once another backend is blocked by `blockerPid`. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend blocked on the backfill's org lock");
}

async function rentals(year: number) {
  const [row] = await sql()<{ count: number }[]>`
    SELECT count(*)::int AS count FROM public.bike_rentals WHERE org_id = ${ids.org} AND year = ${year}`;
  return row?.count ?? 0;
}

describe.skipIf(!client)("annual bike reservations for a year migrated to an event (playa-0i3qp.11.39)", () => {
  beforeAll(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Annual bikes', ${`annual-bikes-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES
        (${ids.org}, ${MIGRATED_YEAR}, 'finalized'), (${ids.org}, ${ANNUAL_YEAR}, 'active'),
        (${ids.org}, ${RACED_YEAR}, 'finalized')`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at)
        VALUES (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', 'published',
          ${`${MIGRATED_YEAR}-08-25`}, ${`${MIGRATED_YEAR}-09-01`}, 'UTC', now()),
          (${ids.racedEvent}, ${ids.org}, ${`burn-${ids.racedEvent}`}, 'Raced burn', 'published',
          ${`${RACED_YEAR}-08-25`}, ${`${RACED_YEAR}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES (${ids.org}, ${ids.event}, ${MIGRATED_YEAR}, 'finalized')`;
      await tx`INSERT INTO public.bike_types (id, org_id, name) VALUES (${ids.type}, ${ids.org}, ${`Cruiser ${ids.type}`})`;
    });
  });

  beforeEach(async () => {
    await sql()`DELETE FROM public.bike_rentals WHERE org_id = ${ids.org}`;
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.bike_rentals WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_types WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("refuses a reservation for the migrated year and writes nothing", async () => {
    await expect(
      reserveMemberFleetBike({ orgId: ids.org, profileId: ids.member, bikeTypeId: ids.type, year: MIGRATED_YEAR }),
    ).rejects.toMatchObject({ code: "validation", message: YEAR_MOVED_TO_EVENT });
    expect(await rentals(MIGRATED_YEAR)).toBe(0);
  });

  it("still reserves for a year with no event", async () => {
    const reserved = await reserveMemberFleetBike({
      orgId: ids.org,
      profileId: ids.member,
      bikeTypeId: ids.type,
      year: ANNUAL_YEAR,
    });
    expect(reserved.status).toBe("pending_waiver");
    expect(await rentals(ANNUAL_YEAR)).toBe(1);
  });

  it("waits for a backfill that holds the org, then reads its new legacy row and refuses", async () => {
    let reservation: Promise<unknown> | undefined;
    await sql().begin(async (backfill) => {
      // The backfill's order: the org FOR NO KEY UPDATE, then the legacy row that moves the year to an event.
      await backfill`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR NO KEY UPDATE`;
      await backfill`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES (${ids.org}, ${ids.racedEvent}, ${RACED_YEAR}, 'finalized')`;
      const [{ pid }] = await backfill<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      reservation = reserveMemberFleetBike({
        orgId: ids.org,
        profileId: ids.member,
        bikeTypeId: ids.type,
        year: RACED_YEAR,
      }).catch((error: unknown) => error);
      await waitForBlockedBy(pid);
    });
    expect(await reservation).toMatchObject({ code: "validation", message: YEAR_MOVED_TO_EVENT });
    expect(await rentals(RACED_YEAR)).toBe(0);
  });

  /** Insert a profile in the org on a second connection, giving up after 1s on a lock wait. */
  async function insertProfileWithin1s() {
    const id = randomUUID();
    await sql().begin(async (tx) => {
      await tx`SET LOCAL lock_timeout = '1s'`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, 'member', 'active')`;
    });
  }

  it("lets a profile insert's foreign-key check through while the backfill holds the org", async () => {
    // A profile insert holds ROW EXCLUSIVE on profiles while its org_id check takes the org FOR KEY
    // SHARE. If the backfill's org lock blocked that check, its later SHARE lock on profiles would
    // deadlock with the insert. FOR NO KEY UPDATE does not block KEY SHARE; FOR UPDATE does.
    const rollback = new Error("rollback");
    for (const mode of ["FOR NO KEY UPDATE", "FOR UPDATE"] as const) {
      let insert: Promise<unknown> | undefined;
      await sql()
        .begin(async (backfill) => {
          await backfill.unsafe(`SELECT id FROM public.organizations WHERE id = $1 ${mode}`, [ids.org]);
          insert = insertProfileWithin1s().then(
            () => "inserted",
            (error: { code?: string }) => error.code,
          );
          await insert;
          throw rollback;
        })
        .catch((error: unknown) => {
          if (error !== rollback) throw error;
        });
      // 55P03 is lock_not_available: the insert waited on the org lock until lock_timeout.
      expect(await insert).toBe(mode === "FOR NO KEY UPDATE" ? "inserted" : "55P03");
    }
  });
});
