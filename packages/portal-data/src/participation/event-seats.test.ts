import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  event: [] as { capacity: number | null; status: string }[],
  held: [] as { profileId: string; status: string }[],
  confirmed: 0,
  mainEvents: [] as string[],
  locks: [] as string[],
}));
vi.mock("../members/event-participation-status", () => ({ countConfirmedParticipations: async () => m.confirmed }));
vi.mock("./mirror", () => ({ findMainEvents: async () => m.mainEvents }));

import { EventFullError } from "@playa-os/portal-infra/errors";

import { APPROVAL_CONFIRMS, assertEventSeats, seatEventOf } from "./event-seats";

// The first select reads the event FOR UPDATE; the second reads the profiles' participations.
const tx = {
  select: () => ({
    from: () => ({
      where: () =>
        Object.assign(Promise.resolve(m.held), {
          limit: () => ({
            for: async (lock: string) => {
              m.locks.push(lock);
              return m.event;
            },
          }),
        }),
    }),
  }),
} as never;

beforeEach(() => {
  m.event = [{ capacity: 2, status: "published" }];
  m.held = [];
  m.confirmed = 0;
  m.mainEvents = [];
  m.locks.length = 0;
});

describe("seatEventOf", () => {
  it("is the application's event when it has one", async () => {
    expect(await seatEventOf(tx, "org", { eventId: "e1", year: 2041 })).toBe("e1");
  });

  it("is the year's single main event for an annual application", async () => {
    m.mainEvents = ["main"];
    expect(await seatEventOf(tx, "org", { eventId: null, year: 2041 })).toBe("main");
  });

  it("is null with no main event or more than one", async () => {
    expect(await seatEventOf(tx, "org", { eventId: null, year: 2041 })).toBeNull();
    m.mainEvents = ["a", "b"];
    expect(await seatEventOf(tx, "org", { eventId: null, year: 2041 })).toBeNull();
  });
});

describe("assertEventSeats", () => {
  it("reads the event FOR UPDATE", async () => {
    await assertEventSeats(tx, "org", "e1", ["p1"]);
    expect(m.locks).toEqual(["update"]);
  });

  it("refuses when the new and pending profiles would exceed capacity", async () => {
    m.confirmed = 1;
    m.held = [{ profileId: "p2", status: "pending" }];
    const refused = assertEventSeats(tx, "org", "e1", ["p1", "p2"]);
    await expect(refused).rejects.toBeInstanceOf(EventFullError);
    await expect(refused).rejects.toMatchObject({
      code: "EVENT_FULL",
      message: EventFullError.MESSAGE,
      extra: { eventId: "e1", confirmed: 1, capacity: 2 },
    });
  });

  // playa-0i3qp.11.59: an approval confirms a waitlisted participation, so it takes a seat there;
  // promote-to-active (the default) leaves it waitlisted and charges nothing.
  it("charges a waitlisted participation only for an approval", async () => {
    m.confirmed = 2;
    m.held = [{ profileId: "p1", status: "waitlisted" }];
    await expect(assertEventSeats(tx, "org", "e1", ["p1"])).resolves.toBeUndefined();
    await expect(assertEventSeats(tx, "org", "e1", ["p1"], APPROVAL_CONFIRMS)).rejects.toBeInstanceOf(EventFullError);
  });

  it("lets an approval confirm a waitlisted participation into a free seat", async () => {
    m.confirmed = 1;
    m.held = [{ profileId: "p1", status: "waitlisted" }];
    await expect(assertEventSeats(tx, "org", "e1", ["p1"], APPROVAL_CONFIRMS)).resolves.toBeUndefined();
  });

  it("allows filling the last seat, counting a repeated profile once", async () => {
    m.confirmed = 1;
    await expect(assertEventSeats(tx, "org", "e1", ["p1", "p1"])).resolves.toBeUndefined();
  });

  it("charges no seat to a confirmed or otherwise-held participation", async () => {
    m.confirmed = 2;
    m.held = [
      { profileId: "p1", status: "confirmed" },
      { profileId: "p2", status: "declined" },
    ];
    await expect(assertEventSeats(tx, "org", "e1", ["p1", "p2"])).resolves.toBeUndefined();
  });

  it("matches an uppercase id to its stored lowercase row (Copilot #2351)", async () => {
    // Capacity 2 with both seats taken: charging "P1" as new would refuse.
    m.confirmed = 2;
    m.held = [{ profileId: "p1", status: "confirmed" }];
    await expect(assertEventSeats(tx, "org", "e1", ["P1", "p1"])).resolves.toBeUndefined();
  });

  it("skips an unlimited or archived event", async () => {
    m.confirmed = 99;
    m.event = [{ capacity: null, status: "published" }];
    await expect(assertEventSeats(tx, "org", "e1", ["p1"])).resolves.toBeUndefined();
    m.event = [{ capacity: 1, status: "archived" }];
    await expect(assertEventSeats(tx, "org", "e1", ["p1"])).resolves.toBeUndefined();
  });

  it("reads nothing for an empty batch", async () => {
    await assertEventSeats(tx, "org", "e1", []);
    expect(m.locks).toEqual([]);
  });
});
