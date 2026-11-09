// @vitest-environment node

/**
 * playa-0i3qp.11.4.10: an admin push to one event reaches that event's member-visible participants
 * only, against an isolated local Postgres. Two events in one camp year have distinct
 * participants: a push to one never reaches the other's, and the push history keeps them apart.
 * The queue send is stubbed (no pgmq here); its payload is checked against the queue's schema.
 */

import { pushQueuePayloadSchema } from "@playa-os/queue";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

const enqueueMock = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/queue", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/queue")>("@playa-os/queue")),
  enqueue: enqueueMock,
}));

import { adminPushHistory, dispatchAdminPush } from "./admin-dispatch";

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

const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  admin: randomUUID(),
  inA: randomUUID(),
  inB: randomUUID(),
  inBoth: randomUUID(),
  declinedA: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  foreignEvent: randomUUID(),
};
const message = { orgId: ids.org, actorProfileId: ids.admin, title: "Gate opens", body: "Bring your pass" };

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** The `userIds` of the push the dispatch queued, sorted, after checking it is a valid event push. */
function queuedRecipients(eventId: string): string[] {
  const payload = enqueueMock.mock.calls.at(-1)?.[1];
  expect(pushQueuePayloadSchema.safeParse(payload).success).toBe(true);
  expect(payload).toMatchObject({ eventId });
  expect(payload).not.toHaveProperty("role");
  return [...payload.userIds].sort();
}

describe.skipIf(!client)("admin push to one of two same-year events (playa-0i3qp.11.4.10)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      for (const org of [ids.org, ids.otherOrg]) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${org}, 'Push events', ${`push-${org}`})`;
      }
      for (const id of [ids.admin, ids.inA, ids.inB, ids.inBoth, ids.declinedA]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, ${id === ids.admin ? "admin" : "member"}, 'active')`;
      }
      // Same year, two events: their participants must never mix.
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.eventA}, ${ids.org}, ${`a-${ids.eventA}`}, 'Spring burn', 'published', '2044-05-01', '2044-05-05', 'UTC', now()),
        (${ids.eventB}, ${ids.org}, ${`b-${ids.eventB}`}, 'Main burn', 'published', '2044-08-25', '2044-09-01', 'UTC', now()),
        (${ids.foreignEvent}, ${ids.otherOrg}, ${`f-${ids.foreignEvent}`}, 'Elsewhere', 'published', '2044-08-25', '2044-09-01', 'UTC', now())`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.org}, ${ids.eventA}, ${ids.inA}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.eventA}, ${ids.inBoth}, 'pending', 'attending'),
        (${ids.org}, ${ids.eventA}, ${ids.declinedA}, 'declined', 'not_attending'),
        (${ids.org}, ${ids.eventB}, ${ids.inB}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.eventB}, ${ids.inBoth}, 'confirmed', 'attending')`;
    });
  });

  beforeEach(async () => {
    enqueueMock.mockReset();
    enqueueMock.mockResolvedValue({ msgId: 1 });
    await sql()`DELETE FROM public.notification_log WHERE org_id = ${ids.org}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.notification_log WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id IN (${ids.org}, ${ids.otherOrg})`;
    });
    await client.end();
  });

  it("reaches only each event's own member-visible participants", async () => {
    expect(await dispatchAdminPush({ ...message, eventId: ids.eventA })).toEqual({ queued: true, recipientCount: 2 });
    expect(queuedRecipients(ids.eventA)).toEqual([ids.inA, ids.inBoth].sort());

    expect(await dispatchAdminPush({ ...message, eventId: ids.eventB })).toEqual({ queued: true, recipientCount: 2 });
    expect(queuedRecipients(ids.eventB)).toEqual([ids.inB, ids.inBoth].sort());
  });

  it("refuses a named recipient from the sibling event, queueing nothing", async () => {
    await expect(dispatchAdminPush({ ...message, eventId: ids.eventA, userIds: [ids.inB] })).rejects.toThrow();
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it("refuses another org's event as NotFound, queueing nothing", async () => {
    await expect(dispatchAdminPush({ ...message, eventId: ids.foreignEvent })).rejects.toThrow(/not found/i);
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it("keeps each event's pushes apart in the history", async () => {
    await dispatchAdminPush({ ...message, eventId: ids.eventA });
    await dispatchAdminPush({ ...message, eventId: ids.eventB, title: "Main gate" });
    await dispatchAdminPush({ ...message, title: "Whole camp" });

    const inA = await adminPushHistory(ids.org, { eventId: ids.eventA });
    expect(inA.total).toBe(1);
    expect(inA.notifications.map((row) => row.title)).toEqual(["Gate opens"]);
    expect((await adminPushHistory(ids.org, {})).total).toBe(3);
  });
});
