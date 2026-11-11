import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lock order, rules and input handling of the bike rental writers (playa-0i3qp.11.2.40,
 * playa-0i3qp.11.2.49). A fake transaction records each step, so the order the lattice requires
 * (event-row-lock-order.md) is asserted on the calls the writer actually makes.
 */

const h = vi.hoisted(() => ({
  log: [] as string[],
  rows: [] as unknown[][],
  sets: [] as Record<string, unknown>[],
  inserts: [] as Record<string, unknown>[],
  lockedProfiles: new Set<string>(),
  wheres: [] as { table: string; condition: unknown }[],
  eventWritable: vi.fn(),
  updateError: null as Error | null,
}));

function tableName(table: unknown): string {
  return String((table as Record<symbol, unknown>)[Symbol.for("drizzle:Name")] ?? "?");
}

function fakeTx() {
  const select = () => {
    let table = "?";
    const chain = {
      from: (t: unknown) => {
        table = tableName(t);
        h.log.push(`read ${table}`);
        return chain;
      },
      where: (condition: unknown) => {
        h.wheres.push({ table, condition });
        return chain;
      },
      limit: () => chain,
      for: (mode: string) => {
        h.log.push(`lock ${table} ${mode}`);
        return chain;
      },
      // biome-ignore lint/suspicious/noThenProperty: the Drizzle builder is awaited directly.
      then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve(h.rows.shift() ?? []).then(resolve),
    };
    return chain;
  };
  const insert = (t: unknown) => ({
    values: (values: Record<string, unknown>) => {
      h.log.push(`insert ${tableName(t)}`);
      h.inserts.push(values);
      const row = { id: "rental-new", status: values.status, depositAmount: values.depositAmount ?? null };
      return { returning: () => Promise.resolve([row]) };
    },
  });
  const update = (t: unknown) => ({
    set: (values: Record<string, unknown>) => {
      h.log.push(`update ${tableName(t)}`);
      h.sets.push(values);
      // Only the rental write fires the window trigger.
      const failure = tableName(t) === "bike_rentals" ? h.updateError : null;
      return { where: () => (failure ? Promise.reject(failure) : Promise.resolve([])) };
    },
  });
  return { select, insert, update };
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(fakeTx()) },
}));
vi.mock("../participation/org-lock", () => ({
  lockOrgKeyShare: vi.fn(async () => {
    h.log.push("org");
  }),
}));
vi.mock("../shelters/profile-lock", () => ({
  lockShelterProfiles: vi.fn(async (_tx: unknown, _org: string, ids: string[]) => {
    h.log.push(`profiles ${ids.join(",")}`);
    return new Set(ids.filter((id) => h.lockedProfiles.has(id)));
  }),
}));
vi.mock("../org/event-writable", () => ({
  assertEventWritable: vi.fn(
    async (_tx: unknown, _org: string, eventId: string | null, options?: { lock?: string }) => {
      h.log.push(`event ${eventId} ${options?.lock ?? "share"}`);
      h.eventWritable(eventId);
    },
  ),
}));

const {
  ACTIVE_RENTAL_EXISTS,
  assignEventBike,
  BIKE_NOT_AVAILABLE,
  checkoutBikeRental,
  EVENT_WINDOW_REQUIRED,
  NOT_TAKING_PART,
  reserveEventBike,
} = await import("./writers");
const { AdminBikeError } = await import("../members/admin-bike-error");

const ORG = "org-1";
const MEMBER = "0f8fad5b-d9cb-469f-a165-70867728950e";
const ADMIN = "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";
const TYPE = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const RENTAL = "6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b";
const BIKE = "9b2e4c1a-3d5f-4e6a-8b7c-1d2e3f4a5b6c";
const EVENT_ID = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const EVENT = { kind: "event" as const, event: { id: EVENT_ID }, year: 2027 };
const ANNUAL = { kind: "annual" as const, year: 2027 };
const SIGNED = { documentId: "waiver-a", signed: true };

const RESERVED = {
  memberId: MEMBER,
  eventId: EVENT_ID,
  status: "reserved",
  waiverSignedAt: "2027-08-01T00:00:00Z",
  depositPaid: true,
};

beforeEach(() => {
  h.log.length = 0;
  h.rows = [];
  h.wheres = [];
  h.sets.length = 0;
  h.inserts.length = 0;
  h.lockedProfiles = new Set([MEMBER, ADMIN]);
  h.eventWritable.mockReset();
  h.updateError = null;
});

describe("reserveEventBike", () => {
  // Rows the writer reads, in order: bike type, active rental, participation.
  const reserveRows = (existing: unknown[] = [], participation: unknown[] = [{ id: MEMBER }]) => [
    [{ depositAmount: "50.00" }],
    existing,
    participation,
  ];

  it("locks the org, the member's profile, the event, the participation, then inserts", async () => {
    h.rows = reserveRows();

    await reserveEventBike(ORG, EVENT, MEMBER, TYPE, SIGNED);

    expect(h.log).toEqual([
      "org",
      `profiles ${MEMBER}`,
      "read bike_types",
      "read bike_rentals",
      `event ${EVENT_ID} share`,
      "read event_participations",
      "lock event_participations share",
      "insert bike_rentals",
    ]);
    expect(h.inserts[0]).toEqual(
      expect.objectContaining({
        memberId: MEMBER,
        typeId: TYPE,
        eventId: EVENT_ID,
        year: 2027,
        orgId: ORG,
        status: "pending_payment",
        depositAmount: "50.00",
        waiverDocumentId: "waiver-a",
      }),
    );
  });

  it("lowercases every id, so an uppercase caller still matches its lock and its row", async () => {
    h.rows = reserveRows();

    await reserveEventBike(
      ORG,
      { ...EVENT, event: { id: EVENT_ID.toUpperCase() } },
      MEMBER.toUpperCase(),
      TYPE.toUpperCase(),
      SIGNED,
    );

    expect(h.log).toContain(`profiles ${MEMBER}`);
    expect(h.log).toContain(`event ${EVENT_ID} share`);
    expect(h.inserts[0]).toEqual(expect.objectContaining({ memberId: MEMBER, typeId: TYPE, eventId: EVENT_ID }));
  });

  it("refuses a member who does not take part in the event, after the event check, with no insert", async () => {
    h.rows = reserveRows([], []);

    await expect(reserveEventBike(ORG, EVENT, MEMBER, TYPE, SIGNED)).rejects.toThrow(NOT_TAKING_PART);
    expect(h.inserts).toHaveLength(0);
  });

  it("refuses an archived event before the insert", async () => {
    h.rows = reserveRows();
    h.eventWritable.mockImplementation(() => {
      throw new Error("Event is archived");
    });

    await expect(reserveEventBike(ORG, EVENT, MEMBER, TYPE, SIGNED)).rejects.toThrow("Event is archived");
    expect(h.inserts).toHaveLength(0);
  });

  it("refuses a second active rental with CONFLICT before the event", async () => {
    h.rows = reserveRows([{ id: "rental-a" }]);

    await expect(reserveEventBike(ORG, EVENT, MEMBER, TYPE, SIGNED)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(h.log).not.toContain(`event ${EVENT_ID} share`);
    expect(h.inserts).toHaveLength(0);
  });

  it("refuses a bike type outside the org with NOT_FOUND", async () => {
    h.rows = [[]];

    await expect(reserveEventBike(ORG, EVENT, MEMBER, TYPE, SIGNED)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(h.inserts).toHaveLength(0);
  });

  it("reads only an active bike type, so a retired type is NOT_FOUND (playa-0i3qp.11.2.64)", async () => {
    h.rows = [[]];

    await expect(reserveEventBike(ORG, EVENT, MEMBER, TYPE, SIGNED)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const typeRead = h.wheres.find((w) => w.table === "bike_types");
    const query = new PgDialect().sqlToQuery(typeRead?.condition as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(query.sql).toContain('"bike_types"."is_active" = $');
    expect(query.params).toContain(true);
    expect(h.inserts).toHaveLength(0);
  });

  it("refuses a member missing from the org before any read", async () => {
    h.lockedProfiles = new Set();

    await expect(reserveEventBike(ORG, EVENT, MEMBER, TYPE, SIGNED)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(h.log).toEqual(["org", `profiles ${MEMBER}`]);
  });

  it("waits on the waiver with no waiver recorded when unsigned", async () => {
    h.rows = reserveRows();

    await reserveEventBike(ORG, EVENT, MEMBER, TYPE, { documentId: "waiver-a", signed: false });

    expect(h.inserts[0]).toEqual(
      expect.objectContaining({ status: "pending_waiver", waiverSignedAt: null, waiverDocumentId: null }),
    );
  });

  it("reserves on the annual scope with no event and no participation check", async () => {
    h.rows = [[{ depositAmount: null }], []];

    await reserveEventBike(ORG, ANNUAL, MEMBER, TYPE, SIGNED);

    expect(h.log).toContain("event null share");
    expect(h.log).not.toContain("read event_participations");
    expect(h.inserts[0]).toEqual(expect.objectContaining({ eventId: null, year: 2027 }));
  });
});

describe("checkoutBikeRental", () => {
  const checkout = (overrides: Partial<Parameters<typeof checkoutBikeRental>[1]> = {}) =>
    checkoutBikeRental(ORG, { actorId: ADMIN, rentalId: RENTAL, bikeInventoryId: BIKE, scope: EVENT, ...overrides });
  /** The unlocked read of the renter, then the locked rental, then the bike. */
  const rows = (rental: unknown = RESERVED, bike: unknown[] = [{ status: "available" }]) => [
    [{ memberId: MEMBER }],
    [rental],
    bike,
  ];
  // The two profiles, in id order: MEMBER (0f8f…) sorts before ADMIN (1b9d…).
  const PROFILES = `profiles ${MEMBER},${ADMIN}`;

  it("locks the org, both profiles in id order, the rental, its event FOR UPDATE, the bike, then writes", async () => {
    h.rows = rows();

    await checkout();

    expect(h.log).toEqual([
      "org",
      "read bike_rentals",
      PROFILES,
      "read bike_rentals",
      "lock bike_rentals no key update",
      `event ${EVENT_ID} update`,
      "read bike_inventory",
      "lock bike_inventory no key update",
      "update bike_inventory",
      "update bike_rentals",
    ]);
    expect(h.sets[0]).toEqual(expect.objectContaining({ status: "rented", currentRenterId: MEMBER }));
    expect(h.sets[1]).toEqual(expect.objectContaining({ bikeId: BIKE, status: "checked_out", checkedOutBy: ADMIN }));
  });

  it("lowercases every id, so an uppercase caller still matches its lock and its rows", async () => {
    h.rows = rows();

    await checkout({
      actorId: ADMIN.toUpperCase(),
      rentalId: RENTAL.toUpperCase(),
      bikeInventoryId: BIKE.toUpperCase(),
    });

    expect(h.log).toContain(PROFILES);
    expect(h.sets[1]).toEqual(expect.objectContaining({ bikeId: BIKE, checkedOutBy: ADMIN }));
  });

  it("checks out org-wide when the scope is null (services/api v1), and still checks the event", async () => {
    h.rows = rows();

    await checkout({ scope: null });

    expect(h.log).toContain(`event ${EVENT_ID} update`);
    expect(h.sets).toHaveLength(2);
  });

  it.each([
    ["the portal's event scope holds that event", EVENT, `event ${EVENT_ID} share`],
    ["the annual scope holds no event", ANNUAL, "event null share"],
    ["v1's org-wide scope holds no event", null, "event null share"],
  ])("for a legacy rental with no event, %s", async (_name, scope, step) => {
    h.rows = rows({ ...RESERVED, eventId: null });

    await checkout({ scope });

    expect(h.log).toContain(step);
    expect(h.log.indexOf(step)).toBeLessThan(h.log.indexOf("read bike_inventory"));
  });

  it("refuses an archived event before the bike or any write", async () => {
    h.rows = rows();
    h.eventWritable.mockImplementation(() => {
      throw new Error("Event is archived");
    });

    await expect(checkout()).rejects.toThrow("Event is archived");
    expect(h.log).not.toContain("read bike_inventory");
    expect(h.sets).toHaveLength(0);
  });

  it.each([
    [{ status: "checked_out" }, "conflict", "Rental is checked_out, cannot check out"],
    [{ waiverSignedAt: null }, "validation", "The member hasn't signed the bike waiver yet"],
    [{ depositPaid: false }, "validation", "The deposit isn't marked paid yet"],
  ])("refuses %j with %s and an actionable message, before the bike lock", async (patch, code, message) => {
    h.rows = rows({ ...RESERVED, ...patch });

    const err = await checkout().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AdminBikeError);
    expect(err).toMatchObject({ code });
    expect((err as Error).message).toContain(message);
    // A return holds the rental and then the bike, so a stale checkout must not wait on the bike.
    expect(h.log).not.toContain("read bike_inventory");
    expect(h.sets).toHaveLength(0);
  });

  it("refuses with conflict when the rental's member changed before its lock", async () => {
    h.rows = rows({ ...RESERVED, memberId: TYPE });

    await expect(checkout()).rejects.toMatchObject({ code: "conflict" });
    expect(h.log).not.toContain("read bike_inventory");
    expect(h.sets).toHaveLength(0);
  });

  it("refuses a bike that is not available with conflict", async () => {
    h.rows = rows(RESERVED, [{ status: "maintenance" }]);

    await expect(checkout()).rejects.toMatchObject({ code: "conflict", message: "Bike is not available for checkout" });
    expect(h.sets).toHaveLength(0);
  });

  it.each([
    ["rental, before any profile lock", [[]], "Rental not found"],
    ["rental at its lock", [[{ memberId: MEMBER }], []], "Rental not found"],
    ["bike", rows(RESERVED, []), "Bike not found"],
  ])("refuses a missing %s with not_found", async (_what, queued, message) => {
    h.rows = queued as unknown[][];

    await expect(checkout()).rejects.toMatchObject({ code: "not_found", message });
    expect(h.sets).toHaveLength(0);
  });

  it("refuses an actor missing from the org before the rental lock", async () => {
    h.rows = rows();
    h.lockedProfiles = new Set([MEMBER]);

    await expect(checkout()).rejects.toMatchObject({ code: "not_found" });
    expect(h.log).toEqual(["org", "read bike_rentals", PROFILES]);
  });
});

describe("assignEventBike", () => {
  const PROFILES = `profiles ${MEMBER},${ADMIN}`;
  const assign = () => assignEventBike(ORG, { actorId: ADMIN, memberId: MEMBER, bikeInventoryId: BIKE, scope: EVENT });
  const TYPE_ROW = [{ typeId: TYPE }];
  const AVAILABLE = [{ status: "available", typeId: TYPE }];

  it("advances the reservation: rental, event FOR UPDATE, then the bike, with no participation check", async () => {
    h.rows = [TYPE_ROW, [{ id: RENTAL }], AVAILABLE];

    await expect(assign()).resolves.toEqual({ rentalId: RENTAL });

    expect(h.log).toEqual([
      "org",
      "read bike_inventory",
      PROFILES,
      "read bike_rentals",
      "lock bike_rentals no key update",
      `event ${EVENT_ID} update`,
      "read bike_inventory",
      "lock bike_inventory no key update",
      "update bike_inventory",
      "update bike_rentals",
    ]);
    expect(h.sets[1]).toEqual(expect.objectContaining({ bikeId: BIKE, status: "checked_out", checkedOutBy: ADMIN }));
    expect(h.inserts).toHaveLength(0);
  });

  it("with no reservation, checks participation after the event and creates a checked_out rental on it", async () => {
    h.rows = [TYPE_ROW, [], [], [{ id: MEMBER }], AVAILABLE];

    await expect(assign()).resolves.toEqual({ rentalId: "rental-new" });

    expect(h.log).toEqual([
      "org",
      "read bike_inventory",
      PROFILES,
      "read bike_rentals",
      "lock bike_rentals no key update",
      `event ${EVENT_ID} update`,
      "read bike_rentals",
      "read event_participations",
      "lock event_participations share",
      "read bike_inventory",
      "lock bike_inventory no key update",
      "update bike_inventory",
      "insert bike_rentals",
    ]);
    expect(h.inserts[0]).toEqual(
      expect.objectContaining({
        memberId: MEMBER,
        typeId: TYPE,
        bikeId: BIKE,
        eventId: EVENT_ID,
        year: 2027,
        orgId: ORG,
        status: "checked_out",
        checkedOutBy: ADMIN,
      }),
    );
  });

  it("refuses a member with another active rental in the event, before the participation and the bike", async () => {
    h.rows = [TYPE_ROW, [], [{ id: "other" }]];

    await expect(assign()).rejects.toMatchObject({ code: "conflict", reason: ACTIVE_RENTAL_EXISTS });
    expect(h.log).not.toContain("read event_participations");
    expect(h.sets).toHaveLength(0);
  });

  it("refuses a member who does not take part in the event, writing nothing", async () => {
    h.rows = [TYPE_ROW, [], [], []];

    await expect(assign()).rejects.toThrow(NOT_TAKING_PART);
    expect(h.sets).toHaveLength(0);
    expect(h.inserts).toHaveLength(0);
  });

  it("refuses a bike that is not available, writing nothing", async () => {
    h.rows = [TYPE_ROW, [{ id: RENTAL }], [{ status: "rented", typeId: TYPE }]];

    await expect(assign()).rejects.toMatchObject({ code: "conflict", reason: BIKE_NOT_AVAILABLE });
    expect(h.sets).toHaveLength(0);
  });

  it("refuses a bike whose type changed after the unlocked read, writing nothing", async () => {
    h.rows = [TYPE_ROW, [{ id: RENTAL }], [{ status: "available", typeId: "other-type" }]];

    await expect(assign()).rejects.toMatchObject({ code: "conflict", reason: undefined });
    expect(h.sets).toHaveLength(0);
  });

  it("turns the window trigger's missing-dates error into EVENT_WINDOW_REQUIRED", async () => {
    h.rows = [TYPE_ROW, [{ id: RENTAL }], AVAILABLE];
    h.updateError = Object.assign(new Error("Failed query"), {
      cause: { code: "23514", constraint_name: "bike_rentals_event_window_required" },
    });

    await expect(assign()).rejects.toMatchObject({ code: "validation", reason: EVENT_WINDOW_REQUIRED });
  });

  it("turns the window trigger's overlap error into a BIKE_NOT_AVAILABLE conflict", async () => {
    h.rows = [TYPE_ROW, [{ id: RENTAL }], AVAILABLE];
    h.updateError = Object.assign(new Error("Failed query"), {
      cause: { code: "23P01", constraint_name: "bike_rentals_event_window_exclusion" },
    });

    await expect(assign()).rejects.toMatchObject({ code: "conflict", reason: BIKE_NOT_AVAILABLE });
  });

  it("rethrows any other database error unchanged", async () => {
    h.rows = [TYPE_ROW, [{ id: RENTAL }], AVAILABLE];
    const other = Object.assign(new Error("boom"), { cause: { code: "23505", constraint_name: "x" } });
    h.updateError = other;

    await expect(assign()).rejects.toBe(other);
  });

  it("refuses an archived event before the bike is locked", async () => {
    h.rows = [TYPE_ROW, [{ id: RENTAL }], AVAILABLE];
    h.eventWritable.mockImplementation(() => {
      throw new Error("archived");
    });

    await expect(assign()).rejects.toThrow("archived");
    expect(h.log).not.toContain("lock bike_inventory no key update");
    expect(h.sets).toHaveLength(0);
  });

  it.each([
    ["bike", [[]], new Set([ADMIN, MEMBER]), "Bike not found"],
    ["member", [TYPE_ROW], new Set([ADMIN]), "Member not found"],
    ["admin", [TYPE_ROW], new Set([MEMBER]), "Admin profile not found"],
  ])("refuses a missing %s with not_found", async (_what, queued, locked, message) => {
    h.rows = queued as unknown[][];
    h.lockedProfiles = locked;

    await expect(assign()).rejects.toMatchObject({ code: "not_found", message });
    expect(h.log).not.toContain(`event ${EVENT_ID} update`);
  });

  it("lowercases every id", async () => {
    h.rows = [TYPE_ROW, [{ id: RENTAL }], AVAILABLE];

    await assignEventBike(ORG, {
      actorId: ADMIN.toUpperCase(),
      memberId: MEMBER.toUpperCase(),
      bikeInventoryId: BIKE.toUpperCase(),
      scope: { ...EVENT, event: { id: EVENT_ID.toUpperCase() } },
    });

    expect(h.log).toContain(PROFILES);
    expect(h.log).toContain(`event ${EVENT_ID} update`);
    expect(h.sets[0]).toEqual(expect.objectContaining({ currentRenterId: MEMBER }));
  });
});
