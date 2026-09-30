import { beforeEach, describe, expect, it, vi } from "vitest";

const { selectQueue, insertQueue, updateQueue, findFirstMock } = vi.hoisted(() => ({
  selectQueue: [] as unknown[][],
  insertQueue: [] as unknown[][],
  updateQueue: [] as unknown[][],
  findFirstMock: vi.fn(),
}));

/**
 * Minimal drizzle-ish fake. `select().from().where()` (awaitable) and
 * `.where().for("update")` share one queued result; update/insert return their
 * queues. The test pushes results in call order per operation.
 */
const tx = {
  select: () => ({
    from: () => ({
      where: () => {
        const rows = selectQueue.shift() ?? [];
        const p = Promise.resolve(rows) as Promise<unknown[]> & { for: (lock: string) => Promise<unknown[]> };
        p.for = () => Promise.resolve(rows);
        return p;
      },
    }),
  }),
  insert: () => ({ values: () => ({ returning: () => Promise.resolve(insertQueue.shift() ?? []) }) }),
  update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve(updateQueue.shift() ?? []) }) }) }),
};

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: (fn: (t: unknown) => unknown) => fn(tx),
    query: { summerCampRsvps: { findFirst: findFirstMock } },
    update: () => ({
      set: () => ({ where: () => ({ returning: () => Promise.resolve(updateQueue.shift() ?? []) }) }),
    }),
  },
}));
vi.mock("@playa-os/db/schema", () => ({
  summerCampEvents: { id: "id", orgId: "orgId", isActive: "isActive", startDate: "startDate" },
  summerCampRsvps: { id: "id", orgId: "orgId", userId: "userId", eventId: "eventId", status: "status" },
}));
vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ op: "and", a }),
  eq: (...a: unknown[]) => ({ op: "eq", a }),
  count: () => ({ op: "count" }),
  desc: (...a: unknown[]) => ({ op: "desc", a }),
}));

import { cancelSummerCampRsvp, upsertSummerCampRsvp } from "./rsvp";

const ORG = "org-1";
const PROFILE = "profile-1";
const EVENT = "event-1";
const event = { id: EVENT, orgId: ORG, isActive: true, maxAttendees: 10 };

beforeEach(() => {
  selectQueue.length = 0;
  insertQueue.length = 0;
  updateQueue.length = 0;
  vi.clearAllMocks();
});

describe("cancelSummerCampRsvp", () => {
  it("cancels an existing RSVP", async () => {
    findFirstMock.mockResolvedValue({ id: "r1", status: "confirmed" });
    updateQueue.push([{ id: "r1", status: "cancelled" }]);
    await expect(cancelSummerCampRsvp({ orgId: ORG, profileId: PROFILE, eventId: EVENT })).resolves.toMatchObject({
      status: "cancelled",
    });
  });

  it("throws NotFound when the RSVP was deleted between read and update", async () => {
    findFirstMock.mockResolvedValue({ id: "r1", status: "confirmed" });
    updateQueue.push([]);
    await expect(cancelSummerCampRsvp({ orgId: ORG, profileId: PROFILE, eventId: EVENT })).rejects.toThrow(
      /not found/i,
    );
  });

  it("throws NotFound when there is no RSVP", async () => {
    findFirstMock.mockResolvedValue(null);
    await expect(cancelSummerCampRsvp({ orgId: ORG, profileId: PROFILE, eventId: EVENT })).rejects.toThrow(
      /not found/i,
    );
  });
});

describe("upsertSummerCampRsvp", () => {
  it("creates a confirmed RSVP when the member has none and capacity allows", async () => {
    selectQueue.push([event]); // event lock
    selectQueue.push([]); // existing rsvp
    selectQueue.push([{ value: 0 }]); // confirmed count
    insertQueue.push([{ id: "rsvp-1", status: "confirmed" }]);

    const result = await upsertSummerCampRsvp({
      orgId: ORG,
      profileId: PROFILE,
      eventId: EVENT,
      nightsAttending: ["2026-05-01"],
      isDayTripOnly: false,
      dietaryRestrictions: null,
      notes: null,
    });

    expect(result).toMatchObject({ id: "rsvp-1", status: "confirmed" });
  });

  it("rejects a new RSVP when the event is at capacity", async () => {
    selectQueue.push([{ ...event, maxAttendees: 1 }]);
    selectQueue.push([]);
    selectQueue.push([{ value: 1 }]);

    await expect(
      upsertSummerCampRsvp({
        orgId: ORG,
        profileId: PROFILE,
        eventId: EVENT,
        nightsAttending: [],
        isDayTripOnly: false,
        dietaryRestrictions: null,
        notes: null,
      }),
    ).rejects.toThrow(/at capacity/);
    expect(insertQueue.length).toBe(0);
  });

  it("updates a pending RSVP, checking capacity first", async () => {
    selectQueue.push([event]);
    selectQueue.push([{ id: "rsvp-9", status: "pending" }]);
    selectQueue.push([{ value: 0 }]);
    updateQueue.push([{ id: "rsvp-9", status: "confirmed" }]);

    const result = await upsertSummerCampRsvp({
      orgId: ORG,
      profileId: PROFILE,
      eventId: EVENT,
      nightsAttending: ["2026-05-02"],
      isDayTripOnly: true,
      dietaryRestrictions: "vegan",
      notes: "arriving late",
    });

    expect(result).toMatchObject({ id: "rsvp-9", status: "confirmed" });
  });

  it("re-confirms a cancelled RSVP, checking capacity first", async () => {
    selectQueue.push([event]);
    selectQueue.push([{ id: "rsvp-2", status: "cancelled" }]);
    selectQueue.push([{ value: 0 }]);
    updateQueue.push([{ id: "rsvp-2", status: "confirmed" }]);

    const result = await upsertSummerCampRsvp({
      orgId: ORG,
      profileId: PROFILE,
      eventId: EVENT,
      nightsAttending: [],
      isDayTripOnly: false,
      dietaryRestrictions: null,
      notes: null,
    });
    expect(result).toMatchObject({ id: "rsvp-2", status: "confirmed" });
  });

  it("throws NotFound when the existing RSVP was deleted before the update", async () => {
    selectQueue.push([event]);
    selectQueue.push([{ id: "rsvp-3", status: "confirmed" }]);
    updateQueue.push([]);
    await expect(
      upsertSummerCampRsvp({
        orgId: ORG,
        profileId: PROFILE,
        eventId: EVENT,
        nightsAttending: [],
        isDayTripOnly: false,
        dietaryRestrictions: null,
        notes: null,
      }),
    ).rejects.toThrow(/not found/i);
  });

  it("throws NotFound for a missing or inactive event", async () => {
    selectQueue.push([{ ...event, isActive: false }]);
    await expect(
      upsertSummerCampRsvp({
        orgId: ORG,
        profileId: PROFILE,
        eventId: EVENT,
        nightsAttending: [],
        isDayTripOnly: false,
        dietaryRestrictions: null,
        notes: null,
      }),
    ).rejects.toThrow(/Summer camp event not found/);
  });
});
