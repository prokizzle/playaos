// @vitest-environment node

/**
 * playa-0i3qp.11.2.40, playa-0i3qp.11.2.49: bike rental writes on archived events, against an
 * isolated local Postgres (ADR-132: archived events are read-only).
 *
 * Each writer takes its row, then holds the event FOR SHARE until commit. Archiving takes the event
 * FOR UPDATE, so the two serialize on that row: a reserve that starts while an archive is in flight
 * waits for it and is then refused. A return and a manual deposit payment are reconciliation and
 * stay allowed on an archived event; a status change, the move to cancelled included, is refused.
 */

import { assignBike } from "@playa-os/db";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { runAdminBikeOperation } from "../members/admin-bikes";
import { checkoutBikeRental, NOT_TAKING_PART, reserveEventBike } from "./writers";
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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 4, prepare: false }) : null;

const YEAR = 2039;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  admin2: randomUUID(),
  attendee: randomUUID(),
  second: randomUUID(),
  outsider: randomUUID(),
  event: randomUUID(),
  archived: randomUUID(),
  type: randomUUID(),
  freeBike: randomUUID(),
  freeBike2: randomUUID(),
  rentedBike: randomUUID(),
  archivedReserved: randomUUID(),
  archivedPending: randomUUID(),
  archivedCheckedOut: randomUUID(),
  liveReserved: randomUUID(),
  liveReserved2: randomUUID(),
  annualReserved: randomUUID(),
  legacyReserved: randomUUID(),
};
/** The camp year the live event was migrated from; its event-less rentals belong to the event. */
const LEGACY_YEAR = YEAR - 10;
/** An annual camp year no event was migrated from: its event-less rentals stay annual. */
const ANNUAL_YEAR = YEAR + 1;

const LIVE = { kind: "event" as const, event: { id: ids.event }, year: YEAR };
const ARCHIVED = { kind: "event" as const, event: { id: ids.archived }, year: YEAR - 1 };
const SIGNED = { documentId: null, signed: true };
const READ_ONLY = { code: "EVENT_READ_ONLY" };

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function count(where: postgres.PendingQuery<postgres.Row[]>) {
  const [row] = await sql()<{ count: number }[]>`SELECT count(*)::int AS count FROM public.bike_rentals WHERE ${where}`;
  return row?.count ?? 0;
}

async function rentalStatus(id: string) {
  const [row] = await sql()<{ status: string }[]>`SELECT status FROM public.bike_rentals WHERE id = ${id}`;
  return row?.status;
}

/** Resolve once another backend is blocked by `blockerPid`; fail well inside the 5 s test timeout. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend blocked on the archive");
}

/** Resolve once at least `count` backends in this database wait on a lock. */
async function waitForLockWaiters(count: number, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`;
    if ((row?.waiting ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Fewer than ${count} backends waiting on a lock`);
}

/** Start `write` while an archive of the live event holds its row, then commit the archive. */
async function duringArchive(write: () => Promise<unknown>) {
  let pending: Promise<unknown> | undefined;
  await sql().begin(async (tx) => {
    const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await tx`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
    pending = write();
    // Keep the rejection from surfacing as unhandled before it is awaited below.
    pending.catch(() => undefined);
    await waitForBlockedBy(pid);
  });
  return pending;
}

describe.skipIf(!client)("bike rental writes on archived events (playa-0i3qp.11.2.40, .11.2.49)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Bike archive', ${`bike-archive-${ids.org}`})`;
      for (const id of [ids.admin, ids.admin2, ids.attendee, ids.second, ids.outsider]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, 'admin', 'active')`;
      }
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', 'published', ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now()),
        (${ids.archived}, ${ids.org}, ${`old-${ids.archived}`}, 'Old burn', 'archived', ${`${YEAR - 1}-08-25`}, ${`${YEAR - 1}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.org}, ${ids.event}, ${ids.attendee}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.event}, ${ids.second}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.archived}, ${ids.attendee}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES (${ids.org}, ${ids.event}, ${LEGACY_YEAR}, 'finalized')`;
      await tx`INSERT INTO public.bike_types (id, org_id, name, deposit_amount)
        VALUES (${ids.type}, ${ids.org}, ${`Cruiser ${ids.type}`}, 50)`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.bike_rentals WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_inventory WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.events SET status = 'published' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
      await tx`UPDATE public.event_participations SET attendance_response = 'attending'
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.attendee}`;
      await tx`INSERT INTO public.bike_inventory (id, org_id, bike_id, type_id, status) VALUES
        (${ids.freeBike}, ${ids.org}, ${`B-${ids.freeBike}`}, ${ids.type}, 'available'),
        (${ids.rentedBike}, ${ids.org}, ${`B-${ids.rentedBike}`}, ${ids.type}, 'rented')`;
      await tx`INSERT INTO public.bike_rentals
        (id, org_id, event_id, year, member_id, type_id, bike_id, status, waiver_signed_at, deposit_paid) VALUES
        (${ids.archivedReserved}, ${ids.org}, ${ids.archived}, ${YEAR - 1}, ${ids.attendee}, ${ids.type}, null, 'reserved', now(), true),
        (${ids.archivedPending}, ${ids.org}, ${ids.archived}, ${YEAR - 1}, ${ids.attendee}, ${ids.type}, null, 'pending_payment', now(), false),
        (${ids.archivedCheckedOut}, ${ids.org}, ${ids.archived}, ${YEAR - 1}, ${ids.attendee}, ${ids.type}, ${ids.rentedBike}, 'checked_out', now(), true)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.bike_rentals WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_inventory WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_types WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it.each<[string, () => Promise<unknown>]>([
    ["reserveEventBike", () => reserveEventBike(ids.org, ARCHIVED, ids.outsider, ids.type, SIGNED)],
    [
      "checkoutBikeRental (portal scope)",
      () =>
        checkoutBikeRental(ids.org, {
          actorId: ids.admin,
          rentalId: ids.archivedReserved,
          bikeInventoryId: ids.freeBike,
          scope: ARCHIVED,
        }),
    ],
    [
      "v1 checkout",
      () =>
        runAdminBikeOperation(ids.org, ids.admin, {
          action: "checkout",
          rentalId: ids.archivedReserved,
          bikeInventoryId: ids.freeBike,
        }),
    ],
    [
      "v1 rental_status to cancelled",
      () =>
        runAdminBikeOperation(ids.org, ids.admin, {
          action: "rental_status",
          rentalId: ids.archivedReserved,
          status: "cancelled",
        }),
    ],
  ])("%s refuses an archived event and changes nothing", async (_name, write) => {
    await expect(write()).rejects.toMatchObject(READ_ONLY);

    expect(await count(sql()`org_id = ${ids.org} AND event_id = ${ids.archived}`)).toBe(3);
    expect(await rentalStatus(ids.archivedReserved)).toBe("reserved");
    const [bike] = await sql()<
      { status: string }[]
    >`SELECT status FROM public.bike_inventory WHERE id = ${ids.freeBike}`;
    expect(bike?.status).toBe("available");
  });

  it("still records a manual deposit payment on an archived event (reconciliation)", async () => {
    await runAdminBikeOperation(ids.org, ids.admin, {
      action: "mark_paid",
      rentalId: ids.archivedPending,
      confirmationNumber: "REF-9",
    });
    expect(await rentalStatus(ids.archivedPending)).toBe("reserved");
  });

  it("still returns a bike on an archived event (reconciliation)", async () => {
    await runAdminBikeOperation(ids.org, ids.admin, {
      action: "return",
      rentalId: ids.archivedCheckedOut,
      depositStatus: "refunded",
    });
    expect(await rentalStatus(ids.archivedCheckedOut)).toBe("returned");
  });

  it("makes a reserve started during an archive wait, then refuses it, with no row", async () => {
    const reserve = duringArchive(() => reserveEventBike(ids.org, LIVE, ids.attendee, ids.type, SIGNED));
    await expect(reserve).rejects.toMatchObject(READ_ONLY);
    expect(await count(sql()`org_id = ${ids.org} AND event_id = ${ids.event}`)).toBe(0);
  });

  it("serializes two reserves by the same member: one row, one conflict", async () => {
    const results = await Promise.allSettled([
      reserveEventBike(ids.org, LIVE, ids.attendee, ids.type, SIGNED),
      reserveEventBike(ids.org, LIVE, ids.attendee.toUpperCase(), ids.type, SIGNED),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rejected = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected?.reason).toMatchObject({ code: "CONFLICT" });
    expect(await count(sql()`org_id = ${ids.org} AND event_id = ${ids.event} AND member_id = ${ids.attendee}`)).toBe(1);
  });

  it("refuses a reserve by a member who does not take part in the event", async () => {
    await expect(reserveEventBike(ids.org, LIVE, ids.outsider, ids.type, SIGNED)).rejects.toMatchObject({
      code: "VALIDATION",
      message: NOT_TAKING_PART,
    });
    expect(await count(sql()`org_id = ${ids.org} AND event_id = ${ids.event}`)).toBe(0);
  });

  // setMemberEventAttendance holds the participation FOR NO KEY UPDATE while it writes the answer;
  // the reserve's FOR SHARE must wait for it and then see not_attending.
  it("makes a reserve wait for a not_attending answer in flight, then refuses it, with no row", async () => {
    let pending: Promise<unknown> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`SELECT id FROM public.event_participations
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.attendee} FOR NO KEY UPDATE`;
      await tx`UPDATE public.event_participations SET attendance_response = 'not_attending'
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.attendee}`;
      pending = reserveEventBike(ids.org, LIVE, ids.attendee, ids.type, SIGNED);
      pending.catch(() => undefined);
      await waitForBlockedBy(pid);
    });
    await expect(pending).rejects.toMatchObject({ code: "VALIDATION", message: NOT_TAKING_PART });
    expect(await count(sql()`org_id = ${ids.org} AND event_id = ${ids.event}`)).toBe(0);
  });

  it("checks out a live rental org-wide from v1, given uppercase ids", async () => {
    await sql()`INSERT INTO public.bike_rentals
      (id, org_id, event_id, year, member_id, type_id, status, waiver_signed_at, deposit_paid)
      VALUES (${ids.liveReserved}, ${ids.org}, ${ids.event}, ${YEAR}, ${ids.attendee}, ${ids.type}, 'reserved', now(), true)`;

    await checkoutBikeRental(ids.org, {
      actorId: ids.admin.toUpperCase(),
      rentalId: ids.liveReserved.toUpperCase(),
      bikeInventoryId: ids.freeBike.toUpperCase(),
      scope: null,
    });

    const [row] = await sql()<{ status: string; bike_id: string; checked_out_by: string }[]>`
      SELECT status, bike_id, checked_out_by FROM public.bike_rentals WHERE id = ${ids.liveReserved}`;
    expect(row).toEqual({ status: "checked_out", bike_id: ids.freeBike, checked_out_by: ids.admin });
  });

  it("never checks out another event's rental through the portal scope", async () => {
    await expect(
      checkoutBikeRental(ids.org, {
        actorId: ids.admin,
        rentalId: ids.archivedReserved,
        bikeInventoryId: ids.freeBike,
        scope: LIVE,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await rentalStatus(ids.archivedReserved)).toBe("reserved");
  });

  async function insertLiveReserved(id: string, eventId: string | null, year: number, memberId = ids.attendee) {
    await sql()`INSERT INTO public.bike_rentals
      (id, org_id, event_id, year, member_id, type_id, status, waiver_signed_at, deposit_paid)
      VALUES (${id}, ${ids.org}, ${eventId}, ${year}, ${memberId}, ${ids.type}, 'reserved', now(), true)`;
  }

  // A registration holds its member's profile FOR UPDATE, then takes the event FOR UPDATE. Checkout
  // sets the bike's current_renter_id, whose foreign key takes that profile FOR KEY SHARE. Taken at
  // the bike update, after checkout holds the event FOR SHARE, the two would deadlock (40P01).
  it("waits for a registration that holds the renter's profile, before the event, then checks out", async () => {
    await insertLiveReserved(ids.liveReserved, ids.event, YEAR);
    let pending: Promise<unknown> | undefined;
    await sql().begin(async (registration) => {
      const [{ pid }] = await registration<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await registration`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${ids.attendee} FOR UPDATE`;
      pending = checkoutBikeRental(ids.org, {
        actorId: ids.admin,
        rentalId: ids.liveReserved,
        bikeInventoryId: ids.freeBike,
        scope: LIVE,
      });
      pending.catch(() => undefined);
      await waitForBlockedBy(pid);
      // The registration's next lock. Checkout must not hold the event yet, or this deadlocks.
      await registration`SET LOCAL lock_timeout = '2s'`;
      await registration`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR UPDATE`;
    });
    await expect(pending).resolves.toBeUndefined();
    expect(await rentalStatus(ids.liveReserved)).toBe("checked_out");
  });

  it("holds the portal scope's event for a legacy rental with no event, so an archive in flight refuses it", async () => {
    await insertLiveReserved(ids.legacyReserved, null, LEGACY_YEAR);
    const write = duringArchive(() =>
      checkoutBikeRental(ids.org, {
        actorId: ids.admin,
        rentalId: ids.legacyReserved,
        bikeInventoryId: ids.freeBike,
        scope: LIVE,
      }),
    );
    await expect(write).rejects.toMatchObject(READ_ONLY);
    expect(await rentalStatus(ids.legacyReserved)).toBe("reserved");
  });

  // The rental update fires bike_rentals_event_window_guard, which takes the event FOR UPDATE. Two
  // checkouts by different admins that both held the event FOR SHARE would each wait for the other
  // to release it, and one would fail with 40P01. A transaction holding FOR SHARE lets both reach
  // their event lock before either can take it.
  it("runs two checkouts on one event one after the other, without deadlocking on the event lock", async () => {
    await sql()`INSERT INTO public.bike_inventory (id, org_id, bike_id, type_id, status)
      VALUES (${ids.freeBike2}, ${ids.org}, ${`B-${ids.freeBike2}`}, ${ids.type}, 'available')`;
    await insertLiveReserved(ids.liveReserved, ids.event, YEAR);
    await insertLiveReserved(ids.liveReserved2, ids.event, YEAR, ids.second);
    let pending: Promise<PromiseSettledResult<void>[]> | undefined;
    await sql().begin(async (holder) => {
      await holder`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR SHARE`;
      pending = Promise.allSettled([
        checkoutBikeRental(ids.org, {
          actorId: ids.admin,
          rentalId: ids.liveReserved,
          bikeInventoryId: ids.freeBike,
          scope: LIVE,
        }),
        checkoutBikeRental(ids.org, {
          actorId: ids.admin2,
          rentalId: ids.liveReserved2,
          bikeInventoryId: ids.freeBike2,
          scope: LIVE,
        }),
      ]);
      await waitForLockWaiters(2);
    });
    const results = await pending;
    expect(results).toEqual([
      { status: "fulfilled", value: undefined },
      { status: "fulfilled", value: undefined },
    ]);
    expect(await rentalStatus(ids.liveReserved)).toBe("checked_out");
    expect(await rentalStatus(ids.liveReserved2)).toBe("checked_out");
  });

  // v1 `/bikes/{id}/assign` (assignBike) and checkout take the same rental and bike. Assign used to
  // update the bike before the rental, checkout the other way round, so the two deadlocked. Assign
  // now locks the rental first: it waits on the bike, checkout waits on assign's rental, and the
  // loser sees the rental already checked out.
  it("serializes a v1 assign with a checkout of the same rental and bike: one wins, one conflicts", async () => {
    await insertLiveReserved(ids.annualReserved, null, ANNUAL_YEAR);
    let assign: Promise<{ rentalId: string }> | undefined;
    let checkout: Promise<void> | undefined;
    await sql().begin(async (holder) => {
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.bike_inventory WHERE org_id = ${ids.org} AND id = ${ids.freeBike} FOR UPDATE`;
      assign = assignBike({
        orgId: ids.org,
        bikeId: ids.freeBike,
        memberId: ids.attendee,
        year: ANNUAL_YEAR,
        assignedByProfileId: ids.admin,
      });
      assign.catch(() => undefined);
      await waitForBlockedBy(pid);
      checkout = checkoutBikeRental(ids.org, {
        actorId: ids.admin2,
        rentalId: ids.annualReserved,
        bikeInventoryId: ids.freeBike,
        scope: null,
      });
      checkout.catch(() => undefined);
      await waitForLockWaiters(2);
    });
    await expect(assign).resolves.toEqual({ rentalId: ids.annualReserved });
    await expect(checkout).rejects.toMatchObject({ code: "conflict" });
    const [row] = await sql()<{ status: string; bike_id: string; checked_out_by: string }[]>`
      SELECT status, bike_id, checked_out_by FROM public.bike_rentals WHERE id = ${ids.annualReserved}`;
    expect(row).toEqual({ status: "checked_out", bike_id: ids.freeBike, checked_out_by: ids.admin });
  });
});
