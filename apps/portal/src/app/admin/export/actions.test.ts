import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * exportMasterPacket emits a CSV containing the member roster with emergency contacts,
 * phone numbers and dietary restrictions — the most sensitive bulk read in the admin
 * surface. It had 0% coverage.
 *
 * The two failure modes worth guarding are both silent:
 *
 *  - A dropped `orgId` filter exports another camp's roster. Nothing about the response
 *    shape changes, so it would look like a working export.
 *  - Dropping the `attendingIds.length > 0` guard leaves `inArray(profiles.id, [])`, which
 *    is not reliably an empty match — an org with nobody marked attending could dump every
 *    profile it can see.
 *
 * Conditions are captured by stubbing drizzle's builders (the pattern used by
 * packages/portal-data/src/givebutter/reconciliation.test.ts) so the org scoping is asserted
 * rather than assumed.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  values?: unknown[];
  conditions?: Condition[];
}

interface ChainCall {
  method: string;
  args: unknown[];
}

const h = vi.hoisted(() => {
  const state = {
    campYears: [] as unknown[],
    profiles: [] as unknown[],
    vendors: [] as unknown[],
    /** One entry per `.select()` — the table it read and the conditions it was given. */
    queries: [] as { table: unknown; calls: ChainCall[] }[],
  };

  function chain(rows: () => unknown[]) {
    const calls: ChainCall[] = [];
    const record = { table: undefined as unknown, calls };
    state.queries.push(record);
    const self: Record<string, unknown> = {};
    for (const m of ["from", "where", "orderBy", "innerJoin", "leftJoin", "limit", "groupBy"]) {
      self[m] = (...args: unknown[]) => {
        calls.push({ method: m, args });
        if (m === "from") record.table = args[0];
        return self;
      };
    }
    // Drizzle builders are thenable; `.where(...)` and `.orderBy(...)` are both awaited directly.
    // biome-ignore lint/suspicious/noThenProperty: intentional thenable stub
    self.then = (resolve: (v: unknown[]) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve(rows()).then(resolve, reject);
    return self;
  }

  return {
    state,
    chain,
    mockReadScope: vi.fn(),
  };
});

/**
 * A Proxy rather than a fixed list: the four packet exports pull in a long tail of tables
 * (and their transitive imports pull in more), so enumerating them by hand just produces
 * "No X export is defined on the mock" one table at a time. Every property resolves to a
 * sentinel carrying its own name, which is all the query recorder needs.
 */
const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string) => {
        if (prop === "__esModule" || typeof prop !== "string") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            {
              get: (_t: Record<string, unknown>, col: string) => (col === "__table" ? prop : `${prop}.${String(col)}`),
            },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("drizzle-orm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  inArray: (left: unknown, values: unknown[]): Condition => ({ type: "inArray", left, values }),
  or: (...conditions: Condition[]): Condition => ({ type: "or", conditions }),
  ne: (left: unknown, right: unknown): Condition => ({ type: "ne", left, right }),
  asc: (left: unknown): Condition => ({ type: "asc", left }),
  isNull: (left: unknown): Condition => ({ type: "isNull", left }),
  isNotNull: (left: unknown): Condition => ({ type: "isNotNull", left }),
}));

// The db barrel loads drizzle-zod schemas that cannot build from the fake tables above, so serve
// only the real annual-rows helper; it composes through the mocked drizzle-orm operators.
vi.mock("@playa-os/db", () => vi.importActual("../../../../../../packages/db/src/queries/annual-rows"));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      // Each select resolves from whichever bucket its `.from()` names; wired below.
      const q = h.state.queries.length;
      return h.chain(() => {
        const table = h.state.queries[q]?.table as { __table?: string } | undefined;
        if (table?.__table === "memberCampYears" || table?.__table === "eventParticipations") return h.state.campYears;
        if (table?.__table === "profiles") return h.state.profiles;
        if (table?.__table === "vendors") return h.state.vendors;
        return [];
      });
    },
  },
}));

// The admin gate and token re-authorization (ADR-132) are covered in request-event-scope tests;
// here the resolved scope is the input.
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
// mockReadScope stands in for the token re-authorization; it resolves `{ orgId, profileId, scope }`.
vi.mock("@/lib/admin-rendered-scope", () => ({
  resolveAdminReadScope: async (_caller: unknown, token: unknown) => (await h.mockReadScope(token)).scope,
}));

const ANNUAL = { kind: "annual", year: 2026 } as const;
const EVENT_A = { kind: "event", event: { id: "event-a", slug: "burn", name: "Burn" }, year: 2026 } as const;

import { exportAllPackets, exportKitchenPacket, exportMasterPacket } from "./actions";

/** Every bound value in a condition tree, so scoping can be asserted. */
function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and" || c.type === "or") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  else if (c.type === "inArray") out.push(...(c.values ?? []));
  return out;
}

function queryFor(tableName: string) {
  return h.state.queries.find((q) => (q.table as { __table?: string })?.__table === tableName);
}

function whereValuesFor(tableName: string): unknown[] {
  const where = queryFor(tableName)?.calls.find((c) => c.method === "where");
  return boundValues(where?.args[0]);
}

describe("exportMasterPacket", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.state.queries.length = 0;
    h.state.campYears = [{ profileId: "member-1", arrivalDate: "2026-08-20", departureDate: "2026-09-01" }];
    h.state.profiles = [
      {
        id: "member-1",
        name: "Ada Member",
        email: "ada@example.com",
        phone: "555-0100",
        emergencyContact: "Bob 555-0101",
        dietaryRestrictions: ["vegan", "nut allergy"],
      },
    ];
    h.state.vendors = [];
    h.mockReadScope.mockReset().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", scope: ANNUAL });
  });

  it("refuses to export when the rendered scope is refused, before any read", async () => {
    h.mockReadScope.mockRejectedValue(new Error("Event scope is no longer current"));

    await expect(exportMasterPacket("annual:2025")).rejects.toThrow("no longer current");
    // Nothing may be read before the scope is known — it is half the scoping.
    expect(h.state.queries).toHaveLength(0);
  });

  it("re-authorizes the token the page rendered", async () => {
    await exportMasterPacket("annual:2026");

    expect(h.mockReadScope).toHaveBeenCalledWith("annual:2026");
  });

  it("scopes every read to the caller's org", async () => {
    await exportMasterPacket("annual:2026");

    // The roster carries emergency contacts and phone numbers; a missing orgId filter here
    // exports another camp's members with no visible change to the output shape.
    for (const table of ["memberCampYears", "profiles", "vendors"]) {
      expect(whereValuesFor(table), `${table} must be filtered by orgId`).toContain("org-1");
    }
  });

  it("scopes the camp-year and vendor reads to the annual scope's year", async () => {
    await exportMasterPacket("annual:2026");

    expect(whereValuesFor("memberCampYears")).toContain(2026);
    expect(whereValuesFor("vendors")).toContain(2026);
  });

  it("skips the profile read entirely when nobody is attending", async () => {
    h.state.campYears = [];

    const result = await exportMasterPacket("annual:2026");

    // Guards the `attendingIds.length > 0` branch: `inArray(profiles.id, [])` is not a
    // dependable empty match, so removing the guard could dump every visible profile.
    expect(queryFor("profiles"), "no profile query should run for an empty attendee list").toBeUndefined();
    expect(result.content).toContain("=== MEMBER ROSTER ===");
  });

  it("restricts the profile read to the attending members", async () => {
    h.state.campYears = [
      { profileId: "member-1", arrivalDate: null, departureDate: null },
      { profileId: "member-2", arrivalDate: null, departureDate: null },
    ];

    await exportMasterPacket("annual:2026");

    const values = whereValuesFor("profiles");
    expect(values).toContain("member-1");
    expect(values).toContain("member-2");
  });

  it("quotes CSV values containing commas, quotes or newlines", async () => {
    h.state.profiles = [
      {
        id: "member-1",
        name: 'Ada "Sparks" Member, Jr',
        email: "ada@example.com",
        phone: "555-0100",
        emergencyContact: "Bob\n555-0101",
        dietaryRestrictions: null,
      },
    ];

    const { content } = await exportMasterPacket("annual:2026");

    // Without escaping, the comma in the name would shift every later column and the
    // newline would split one member across two rows — silent corruption, not an error.
    expect(content).toContain('"Ada ""Sparks"" Member, Jr"');
    expect(content).toContain('"Bob\n555-0101"');
  });

  it("flattens dietary restrictions into a single cell", async () => {
    const { content } = await exportMasterPacket("annual:2026");

    expect(content).toContain('"vegan, nut allergy"');
  });

  it("names the file for the annual year and declares CSV", async () => {
    const result = await exportMasterPacket("annual:2026");

    expect(result.filename).toBe("master-packet-2026.csv");
    expect(result.contentType).toBe("text/csv");
  });

  it("emits both sections even when a section is empty", async () => {
    const { content } = await exportMasterPacket("annual:2026");

    expect(content).toContain("=== MEMBER ROSTER ===");
    expect(content).toContain("=== VENDOR CONTRACTS ===");
  });
});

/**
 * exportAllPackets fans the four exports out through Promise.all, so the queries of one
 * packet interleave with another's. That is the path the "export everything" button uses,
 * and it was untested — including whether the scoping above still holds once the reads are
 * concurrent rather than sequential.
 */
describe("exportAllPackets", () => {
  beforeEach(() => {
    h.state.queries.length = 0;
    h.mockReadScope.mockReset().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", scope: ANNUAL });
  });

  it("returns the four packets in a stable order", async () => {
    const results = await exportAllPackets("annual:2026");

    expect(results).toHaveLength(4);
    expect(results.map((r) => r.filename)).toEqual([
      "master-packet-2026.csv",
      "kitchen-packet-2026.csv",
      "infrastructure-packet-2026.csv",
      "build-strike-packet-2026.csv",
    ]);
  });

  it("scopes every query across all four packets to the caller's org", async () => {
    await exportAllPackets("annual:2026");

    // Stronger than the per-table assertions above: every read issued by every packet must
    // carry the org, so a missing filter in the kitchen or infrastructure export is caught
    // too — and interleaving cannot let one slip through unchecked.
    const withWhere = h.state.queries.filter((q) => q.calls.some((c) => c.method === "where"));
    expect(withWhere.length).toBeGreaterThan(3);

    const unscoped = withWhere
      .filter((q) => !boundValues(q.calls.find((c) => c.method === "where")?.args[0]).includes("org-1"))
      .map((q) => (q.table as { __table?: string })?.__table ?? "unknown");

    expect(unscoped, "every filtered read must be scoped to the caller's org").toEqual([]);
  });
});

/**
 * The event path (ADR-132, playa-0i3qp.11.2.16): with event A selected, every event-tagged read is
 * keyed by A's id and never by the year, so event B in the same year never reaches the packet.
 */
describe("exports for a selected event", () => {
  beforeEach(() => {
    h.state.queries.length = 0;
    h.state.campYears = [
      { profileId: "member-1", arrivalDate: "2026-08-20", departureDate: null, dietaryRestrictions: ["gluten-free"] },
    ];
    h.state.profiles = [
      {
        id: "member-1",
        name: "Ada Member",
        email: "ada@example.com",
        phone: null,
        emergencyContact: null,
        dietaryRestrictions: ["vegan"],
      },
    ];
    h.mockReadScope.mockReset().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", scope: EVENT_A });
  });

  it("reads the roster from event A's participations, not the camp year's rows", async () => {
    const { content, filename } = await exportMasterPacket("event-a");

    expect(h.mockReadScope).toHaveBeenCalledWith("event-a");
    expect(queryFor("memberCampYears")).toBeUndefined();
    const values = whereValuesFor("eventParticipations");
    expect(values).toContain("event-a");
    expect(values).toContain("org-1");
    expect(values).not.toContain(2026);
    expect(filename).toBe("master-packet-burn.csv");
    // The event participation's restrictions replace the profile's, as in the Sheets export.
    expect(content).toContain("gluten-free");
    expect(content).not.toContain("vegan");
  });

  it("falls back to the profile's restrictions when the event answer is null (unanswered)", async () => {
    h.state.campYears = [{ profileId: "member-1", arrivalDate: null, departureDate: null, dietaryRestrictions: null }];

    const master = await exportMasterPacket("event-a");
    const kitchen = await exportKitchenPacket("event-a");

    expect(master.content).toContain("vegan");
    expect(kitchen.content).toContain("Ada Member");
    expect(kitchen.content).toContain("vegan");
  });

  it("keeps an explicit empty event answer over the profile's restrictions", async () => {
    h.state.campYears = [{ profileId: "member-1", arrivalDate: null, departureDate: null, dietaryRestrictions: [] }];

    const master = await exportMasterPacket("event-a");

    expect(master.content).not.toContain("vegan");
  });

  it("keys every event-tagged read across all packets by event A, and leaves vendors and inventory annual", async () => {
    await exportAllPackets("event-a");

    for (const table of ["eventParticipations", "eventDailyHeadcount", "menuItems", "shelters", "tasks"]) {
      const values = whereValuesFor(table);
      expect(values, `${table} must be keyed by event A`).toContain("event-a");
      expect(values, `${table} must not be keyed by the year`).not.toContain(2026);
    }
    expect(queryFor("memberCampYears")).toBeUndefined();
    expect(queryFor("dailyHeadcount")).toBeUndefined();
    for (const table of ["vendors", "inventoryItems"]) {
      expect(whereValuesFor(table), `${table} stays annual`).toContain(2026);
    }
  });
});
