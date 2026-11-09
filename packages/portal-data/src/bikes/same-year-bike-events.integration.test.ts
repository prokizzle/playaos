// @vitest-environment node

/**
 * playa-0i3qp.11.3.10: two events in one camp year keep their bike rentals apart, against an
 * isolated local Postgres (ADR-132). A reservation, an admin assign and the admin rentals list each
 * act on the requested event only: the other event's rental never blocks, moves or shows up.
 */

import { listAdminBikeRentals } from "@playa-os/db";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { bikeRentalScopeCondition } from "../members/bike-rental-scope";
import {
  ACTIVE_RENTAL_EXISTS,
  assignEventBike,
  BIKE_NOT_AVAILABLE,
  EVENT_WINDOW_REQUIRED,
  NOT_TAKING_PART,
  reserveEventBike,
} from "./writers";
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

const YEAR = 2043;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  both: randomUUID(),
  onlyB: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  undated: randomUUID(),
  overlap: randomUUID(),
  type: randomUUID(),
  bikeA: randomUUID(),
  bikeB: randomUUID(),
};
const A = { kind: "event" as const, event: { id: ids.eventA }, year: YEAR };
const B = { kind: "event" as const, event: { id: ids.eventB }, year: YEAR };
const SIGNED = { documentId: null, signed: true };

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function rentalsOf(memberId: string) {
  return sql()<{ eventId: string; status: string; bikeId: string | null }[]>`
    SELECT event_id AS "eventId", status, bike_id AS "bikeId" FROM public.bike_rentals
    WHERE org_id = ${ids.org} AND member_id = ${memberId} ORDER BY event_id`;
}

describe.skipIf(!client)("bike rentals of two same-year events (playa-0i3qp.11.3.10)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Bike two events', ${`bike-two-${ids.org}`})`;
      for (const id of [ids.admin, ids.both, ids.onlyB]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, ${id === ids.admin ? "admin" : "member"}, 'active')`;
      }
      // Same year, separate windows, so one bike may serve both without a window conflict.
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.eventA}, ${ids.org}, ${`a-${ids.eventA}`}, 'Spring burn', 'published', ${`${YEAR}-05-01`}, ${`${YEAR}-05-05`}, 'UTC', now()),
        (${ids.eventB}, ${ids.org}, ${`b-${ids.eventB}`}, 'Main burn', 'published', ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now()),
        (${ids.overlap}, ${ids.org}, ${`o-${ids.overlap}`}, 'Spring build', 'published', ${`${YEAR}-05-03`}, ${`${YEAR}-05-07`}, 'UTC', now())`;
      // A draft with no dates: its rentals have no operational window, so no bike can be assigned.
      await tx`INSERT INTO public.events (id, org_id, slug, name, status)
        VALUES (${ids.undated}, ${ids.org}, ${`u-${ids.undated}`}, 'Undated', 'draft')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.org}, ${ids.eventA}, ${ids.both}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.eventB}, ${ids.both}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.eventB}, ${ids.onlyB}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.undated}, ${ids.both}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.overlap}, ${ids.onlyB}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.bike_types (id, org_id, name, deposit_amount)
        VALUES (${ids.type}, ${ids.org}, ${`Cruiser ${ids.type}`}, 50)`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.bike_rentals WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_inventory WHERE org_id = ${ids.org}`;
      await tx`INSERT INTO public.bike_inventory (id, org_id, bike_id, type_id, status) VALUES
        (${ids.bikeA}, ${ids.org}, ${`B-${ids.bikeA}`}, ${ids.type}, 'available'),
        (${ids.bikeB}, ${ids.org}, ${`B-${ids.bikeB}`}, ${ids.type}, 'available')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.bike_rentals WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_inventory WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_types WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("lets a member reserve in each event, and still refuses a second reserve in the same one", async () => {
    await reserveEventBike(ids.org, A, ids.both, ids.type, SIGNED);
    await reserveEventBike(ids.org, B, ids.both, ids.type, SIGNED);

    await expect(reserveEventBike(ids.org, A, ids.both, ids.type, SIGNED)).rejects.toThrow(
      "You already have an active bike reservation",
    );
    expect((await rentalsOf(ids.both)).map((r) => r.eventId).sort()).toEqual([ids.eventA, ids.eventB].sort());
  });

  it("lists each event's rentals only", async () => {
    await reserveEventBike(ids.org, A, ids.both, ids.type, SIGNED);
    await reserveEventBike(ids.org, B, ids.onlyB, ids.type, SIGNED);

    const inA = await listAdminBikeRentals(ids.org, bikeRentalScopeCondition(ids.org, A), YEAR);
    const inB = await listAdminBikeRentals(ids.org, bikeRentalScopeCondition(ids.org, B), YEAR);

    expect(inA.map((r) => [r.memberId, r.eventId])).toEqual([[ids.both, ids.eventA]]);
    expect(inB.map((r) => [r.memberId, r.eventId])).toEqual([[ids.onlyB, ids.eventB]]);
  });

  it("advances only the reservation in the assigned event", async () => {
    await sql()`INSERT INTO public.bike_rentals (org_id, event_id, year, member_id, type_id, status, waiver_signed_at, deposit_paid) VALUES
      (${ids.org}, ${ids.eventA}, ${YEAR}, ${ids.both}, ${ids.type}, 'reserved', now(), true),
      (${ids.org}, ${ids.eventB}, ${YEAR}, ${ids.both}, ${ids.type}, 'reserved', now(), true)`;

    await assignEventBike(ids.org, { actorId: ids.admin, memberId: ids.both, bikeInventoryId: ids.bikeB, scope: B });

    const byEvent = Object.fromEntries((await rentalsOf(ids.both)).map((r) => [r.eventId, r]));
    expect(byEvent[ids.eventB]).toMatchObject({ status: "checked_out", bikeId: ids.bikeB });
    expect(byEvent[ids.eventA]).toMatchObject({ status: "reserved", bikeId: null });
  });

  it("creates a rental in the assigned event when the member's only rental is in the other", async () => {
    await reserveEventBike(ids.org, B, ids.both, ids.type, SIGNED);

    await assignEventBike(ids.org, { actorId: ids.admin, memberId: ids.both, bikeInventoryId: ids.bikeA, scope: A });

    const byEvent = Object.fromEntries((await rentalsOf(ids.both)).map((r) => [r.eventId, r]));
    expect(byEvent[ids.eventA]).toMatchObject({ status: "checked_out", bikeId: ids.bikeA });
    expect(byEvent[ids.eventB]).toMatchObject({ status: "pending_payment", bikeId: null });
  });

  it("refuses an assign over an active rental in the same event, and keeps the bike available", async () => {
    await reserveEventBike(ids.org, A, ids.both, ids.type, SIGNED);

    await expect(
      assignEventBike(ids.org, { actorId: ids.admin, memberId: ids.both, bikeInventoryId: ids.bikeA, scope: A }),
    ).rejects.toMatchObject({ code: "conflict", reason: ACTIVE_RENTAL_EXISTS });
    const [bike] = await sql()<{ status: string }[]>`SELECT status FROM public.bike_inventory WHERE id = ${ids.bikeA}`;
    expect(bike?.status).toBe("available");
  });

  it("refuses an assign in an event the member does not take part in, though they take part in the other", async () => {
    await expect(
      assignEventBike(ids.org, { actorId: ids.admin, memberId: ids.onlyB, bikeInventoryId: ids.bikeA, scope: A }),
    ).rejects.toThrow(NOT_TAKING_PART);
    expect(await rentalsOf(ids.onlyB)).toEqual([]);
  });

  it("refuses a bike a reservation in an overlapping event holds as BIKE_NOT_AVAILABLE, writing nothing", async () => {
    // The overlapping event's reservation already names bike A; the bike itself stays available.
    await sql()`INSERT INTO public.bike_rentals (org_id, event_id, year, member_id, type_id, bike_id, status, waiver_signed_at, deposit_paid)
      VALUES (${ids.org}, ${ids.overlap}, ${YEAR}, ${ids.onlyB}, ${ids.type}, ${ids.bikeA}, 'reserved', now(), true)`;

    await expect(
      assignEventBike(ids.org, { actorId: ids.admin, memberId: ids.both, bikeInventoryId: ids.bikeA, scope: A }),
    ).rejects.toMatchObject({ code: "conflict", reason: BIKE_NOT_AVAILABLE });
    expect(await rentalsOf(ids.both)).toEqual([]);
    const [bike] = await sql()<{ status: string }[]>`SELECT status FROM public.bike_inventory WHERE id = ${ids.bikeA}`;
    expect(bike?.status).toBe("available");
  });

  it("refuses an assign in an event with no dates as EVENT_WINDOW_REQUIRED, writing nothing", async () => {
    const undated = { kind: "event" as const, event: { id: ids.undated }, year: YEAR };

    await expect(
      assignEventBike(ids.org, { actorId: ids.admin, memberId: ids.both, bikeInventoryId: ids.bikeA, scope: undated }),
    ).rejects.toMatchObject({ code: "validation", reason: EVENT_WINDOW_REQUIRED });
    expect(await rentalsOf(ids.both)).toEqual([]);
    const [bike] = await sql()<{ status: string }[]>`SELECT status FROM public.bike_inventory WHERE id = ${ids.bikeA}`;
    expect(bike?.status).toBe("available");
  });
});
