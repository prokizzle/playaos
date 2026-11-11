// @vitest-environment node

/**
 * Ticket and vehicle-pass rows for two same-year events never mix, the gap projection counts only
 * confirmed attendees, and an event write never touches member_camp_years (ADR-132,
 * playa-0i3qp.11.3.7 / 11.2.9). Runs only against an isolated local Supabase database: set
 * REQUIRE_EVENT_TICKET_TESTS=1.
 */
import type { Tx } from "@playa-os/db";
import * as schema from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_TICKET_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_TICKET_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const db = client ? drizzle(client, { schema }) : null;

const ids = {
  org: randomUUID(),
  confirmed: randomUUID(),
  pending: randomUUID(),
  notAttending: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
};
const year = 2039;

const { getEventTicketGaps, listEventTicketRows } = await import("@playa-os/db");
const { writeParticipation } = await import("./write");

describe.skipIf(!client)("event ticket rows — isolated local Supabase", () => {
  beforeAll(async () => {
    if (!client) return;
    const members = [ids.confirmed, ids.pending, ids.notAttending];
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${ids.org}, 'Ticket Camp', ${`tickets-${ids.org}`})`;
      for (const id of members) {
        await tx`INSERT INTO auth.users (id, email) VALUES (${id}, ${`tickets-${id}@events.invalid`})`;
        await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status, first_name, last_name, email)
          VALUES (${id}, ${ids.org}, ${id}, ${id.slice(0, 12)}, 'member', 'active', ${`m-${id.slice(0, 4)}`}, '',
            ${`tickets-${id}@events.invalid`})`;
      }
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date) VALUES
        (${ids.eventA}, ${ids.org}, 'first-2039', 'First 2039', 'draft', '2039-06-01'),
        (${ids.eventB}, ${ids.org}, 'second-2039', 'Second 2039', 'draft', '2039-08-20')`;
      // A: one confirmed attendee needing a ticket, one pending, one not attending — all without tickets.
      // B: only the confirmed member, who already has a ticket there.
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.org}, ${ids.eventA}, ${ids.confirmed}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.eventA}, ${ids.pending}, 'pending', NULL),
        (${ids.org}, ${ids.eventA}, ${ids.notAttending}, 'confirmed', 'not_attending'),
        (${ids.org}, ${ids.eventB}, ${ids.confirmed}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.camp_participation_details (org_id, event_id, participation_id, ticket_status)
        SELECT org_id, event_id, id, 'have_ticket' FROM public.event_participations
        WHERE org_id = ${ids.org} AND event_id = ${ids.eventB}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id IN (${ids.confirmed}, ${ids.pending}, ${ids.notAttending})`;
    });
    await client.end();
  });

  it("lists each event's own rows with participation status and attendance", async () => {
    const a = await listEventTicketRows(ids.org, ids.eventA);
    const b = await listEventTicketRows(ids.org, ids.eventB);
    expect(a.map((row) => row.userId).sort()).toEqual([ids.confirmed, ids.pending, ids.notAttending].sort());
    expect(a.every((row) => row.eventId === ids.eventA && row.ticketStatus === null)).toBe(true);
    expect(a.find((row) => row.userId === ids.pending)).toMatchObject({ participationStatus: "pending" });
    expect(b).toEqual([
      expect.objectContaining({ userId: ids.confirmed, eventId: ids.eventB, ticketStatus: "have_ticket" }),
    ]);
  });

  it("counts only confirmed attendees in the gap; pending and not-attending stay in the table only", async () => {
    const gapsA = await getEventTicketGaps(ids.org, ids.eventA);
    expect(gapsA.map((row) => row.userId)).toEqual([ids.confirmed]);
    expect(await getEventTicketGaps(ids.org, ids.eventB)).toEqual([]);
  });

  it("an event write updates that event's details only and never writes member_camp_years", async () => {
    if (!db || !client) throw new Error("no database");
    const result = await db.transaction((tx) =>
      writeParticipation(
        tx as unknown as Tx,
        { orgId: ids.org, profileId: ids.confirmed, scope: { eventId: ids.eventA } },
        { ticketStatus: "have_ticket", vehiclePassStatus: "need_pass" },
        { create: false },
      ),
    );
    expect(result.event.status).toBe("written");
    const [a] = await listEventTicketRows(ids.org, ids.eventA, { userId: ids.confirmed });
    expect(a).toMatchObject({ ticketStatus: "have_ticket", vehiclePassStatus: "need_pass" });
    const [b] = await listEventTicketRows(ids.org, ids.eventB, { userId: ids.confirmed });
    expect(b).toMatchObject({ ticketStatus: "have_ticket", vehiclePassStatus: null });
    const annual = await client`SELECT 1 FROM public.member_camp_years WHERE org_id = ${ids.org} AND year = ${year}`;
    expect(annual).toHaveLength(0);
  });

  it("an event write for a member with no participation creates none", async () => {
    if (!db || !client) throw new Error("no database");
    const result = await db.transaction((tx) =>
      writeParticipation(
        tx as unknown as Tx,
        { orgId: ids.org, profileId: ids.pending, scope: { eventId: ids.eventB } },
        { ticketStatus: "have_ticket" },
        { create: false },
      ),
    );
    expect(result.event).toMatchObject({ status: "skipped", reason: "no_participation" });
    expect(await listEventTicketRows(ids.org, ids.eventB, { userId: ids.pending })).toEqual([]);
  });
});
