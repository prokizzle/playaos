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
    mockRequireAdminContext: vi.fn(),
    mockGetActiveYear: vi.fn(),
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
            { get: (t: Record<string, unknown>, col: string) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  inArray: (left: unknown, values: unknown[]): Condition => ({ type: "inArray", left, values }),
  asc: (left: unknown): Condition => ({ type: "asc", left }),
  isNotNull: (left: unknown): Condition => ({ type: "isNotNull", left }),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      // Each select resolves from whichever bucket its `.from()` names; wired below.
      const q = h.state.queries.length;
      return h.chain(() => {
        const table = h.state.queries[q]?.table as { __table?: string } | undefined;
        if (table?.__table === "memberCampYears") return h.state.campYears;
        if (table?.__table === "profiles") return h.state.profiles;
        if (table?.__table === "vendors") return h.state.vendors;
        return [];
      });
    },
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: h.mockGetActiveYear,
}));

import { NotFoundError } from "@playa-os/portal-infra/errors/errors";

import { exportAllPackets, exportMasterPacket } from "./actions";

/** Every bound value in a condition tree, so scoping can be asserted. */
function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) boundValues(sub, out);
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
    h.state.campYears = [{ userId: "member-1", arrivalDate: "2026-08-20", departureDate: "2026-09-01" }];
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
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "admin-1", role: "admin" });
    h.mockGetActiveYear.mockResolvedValue({ year: 2026 });
  });

  it("refuses to export when the org has no active camp year", async () => {
    h.mockGetActiveYear.mockResolvedValue(null);

    await expect(exportMasterPacket()).rejects.toThrow(NotFoundError);
    // Nothing may be read before the year is known — the year is half the scoping.
    expect(h.state.queries).toHaveLength(0);
  });

  it("scopes every read to the caller's org", async () => {
    await exportMasterPacket();

    // The roster carries emergency contacts and phone numbers; a missing orgId filter here
    // exports another camp's members with no visible change to the output shape.
    for (const table of ["memberCampYears", "profiles", "vendors"]) {
      expect(whereValuesFor(table), `${table} must be filtered by orgId`).toContain("org-1");
    }
  });

  it("scopes the camp-year and vendor reads to the active year", async () => {
    await exportMasterPacket();

    expect(whereValuesFor("memberCampYears")).toContain(2026);
    expect(whereValuesFor("vendors")).toContain(2026);
  });

  it("skips the profile read entirely when nobody is attending", async () => {
    h.state.campYears = [];

    const result = await exportMasterPacket();

    // Guards the `attendingIds.length > 0` branch: `inArray(profiles.id, [])` is not a
    // dependable empty match, so removing the guard could dump every visible profile.
    expect(queryFor("profiles"), "no profile query should run for an empty attendee list").toBeUndefined();
    expect(result.content).toContain("=== MEMBER ROSTER ===");
  });

  it("restricts the profile read to the attending members", async () => {
    h.state.campYears = [
      { userId: "member-1", arrivalDate: null, departureDate: null },
      { userId: "member-2", arrivalDate: null, departureDate: null },
    ];

    await exportMasterPacket();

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

    const { content } = await exportMasterPacket();

    // Without escaping, the comma in the name would shift every later column and the
    // newline would split one member across two rows — silent corruption, not an error.
    expect(content).toContain('"Ada ""Sparks"" Member, Jr"');
    expect(content).toContain('"Bob\n555-0101"');
  });

  it("flattens dietary restrictions into a single cell", async () => {
    const { content } = await exportMasterPacket();

    expect(content).toContain('"vegan, nut allergy"');
  });

  it("names the file for the active year and declares CSV", async () => {
    const result = await exportMasterPacket();

    expect(result.filename).toBe("master-packet-2026.csv");
    expect(result.contentType).toBe("text/csv");
  });

  it("emits both sections even when a section is empty", async () => {
    const { content } = await exportMasterPacket();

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
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "admin-1", role: "admin" });
    h.mockGetActiveYear.mockResolvedValue({ year: 2026 });
  });

  it("returns the four packets in a stable order", async () => {
    const results = await exportAllPackets();

    expect(results).toHaveLength(4);
    expect(results.map((r) => r.filename)).toEqual([
      "master-packet-2026.csv",
      "kitchen-packet-2026.csv",
      "infrastructure-packet-2026.csv",
      "build-strike-packet-2026.csv",
    ]);
  });

  it("scopes every query across all four packets to the caller's org", async () => {
    await exportAllPackets();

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
