import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  results: [] as unknown[][],
  calls: [] as { method: string; args: unknown[] }[],
  activeYear: vi.fn(),
}));

/** A select chain that records every builder call and resolves to the next queued result. */
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      const result = Promise.resolve(m.results.shift() ?? []);
      const chain: Record<string, unknown> = result as unknown as Record<string, unknown>;
      for (const method of ["from", "leftJoin", "innerJoin", "where", "groupBy", "orderBy", "limit"])
        chain[method] = (...args: unknown[]) => {
          m.calls.push({ method, args });
          return chain;
        };
      return chain;
    },
  },
}));
vi.mock("../queries/active-year", () => ({ getActiveCampYear: m.activeYear }));

const { getEmailComposerOptions, getEmailRecipients } = await import("./admin-recipients");

const dialect = new PgDialect();
/** The rendered WHERE of the n-th `.where()` call. */
function whereAt(n = 0) {
  const call = m.calls.filter((c) => c.method === "where")[n];
  return dialect.sqlToQuery(call?.args[0] as SQL);
}

beforeEach(() => {
  m.results = [];
  m.calls = [];
  m.activeYear.mockReset().mockResolvedValue(2030);
});

describe("getEmailRecipients", () => {
  it("bounds the database audience read and excludes blank emails before the limit", async () => {
    m.results.push([{ id: "p1", name: "Member", email: "member@example.com" }]);
    await expect(getEmailRecipients("org-1", {}, 5_001)).resolves.toHaveLength(1);
    expect(m.calls.find((call) => call.method === "limit")?.args).toEqual([5_001]);
    expect(whereAt().sql.toLowerCase()).toContain("nullif(btrim(");
    expect(whereAt().sql.toLowerCase()).toContain("is not null");
  });

  it("targets explicit member ids within the camp and ignores the other filters", async () => {
    m.results.push([{ id: "p1", name: "A", email: "a@example.com" }]);
    await getEmailRecipients("org-1", { memberIds: ["p1"], status: ["active"], isAttending: true });
    const { sql, params } = whereAt();
    expect(sql).toContain('"profiles"."org_id" = $1');
    expect(sql).toContain('"profiles"."id" in ($2)');
    expect(sql).not.toContain('"profiles"."status"');
    expect(params).toEqual(["org-1", "p1"]);
    expect(m.activeYear).not.toHaveBeenCalled();
  });

  it("scopes status, role and tag filters to the camp", async () => {
    await getEmailRecipients("org-1", { status: ["active"], roles: ["admin"], tagIds: ["t1"] });
    const { sql, params } = whereAt();
    expect(sql).toContain('"profiles"."status" in');
    expect(sql).toContain('"profiles"."role" in');
    // The tag subquery is tenant-scoped, not just keyed by tag id.
    expect(sql).toMatch(/"member_tag_assignments"\."org_id" = \$\d+/);
    expect(params).toEqual(expect.arrayContaining(["org-1", "active", "admin", "t1"]));
    expect(m.activeYear).not.toHaveBeenCalled();
  });

  it("reads payment and attendance for the active camp year, negating attendance when false", async () => {
    await getEmailRecipients("org-1", { paymentStatus: ["unpaid"], isAttending: false, isBuildWeek: true });
    expect(m.activeYear).toHaveBeenCalledWith("org-1");
    const { sql, params } = whereAt();
    expect(sql).toContain('"user_payment_status"."year" =');
    expect(sql).toContain("not (exists(select 1 from");
    expect(sql).toContain("'attending'");
    expect(sql).toContain('"member_camp_years"."is_build_week" =');
    expect(params).toEqual(expect.arrayContaining(["org-1", 2030, "unpaid", true]));
  });

  it("drops recipients with a blank or missing email", async () => {
    m.results.push([
      { id: "p1", name: "A", email: "a@example.com" },
      { id: "p2", name: "B", email: "  " },
      { id: "p3", name: "C", email: null },
    ]);
    await expect(getEmailRecipients("org-1", {})).resolves.toEqual([{ id: "p1", name: "A", email: "a@example.com" }]);
  });
});

describe("getEmailComposerOptions", () => {
  it("maps segment counts, defaults tag colours and drops members without an email", async () => {
    m.results.push(
      [{ id: "t1", name: "Kitchen", color: null, memberCount: 3 }],
      [
        { id: "p1", name: "A", email: "a@example.com" },
        { id: "p2", name: "B", email: "" },
      ],
      [{ unpaid: 4, rv: 1 }],
      [{ admins: 2, active: 30 }],
      [{ build: 7, ticket: 5 }],
      [{ count: 9 }],
    );
    const result = await getEmailComposerOptions("org-1");
    expect(result.tags).toEqual([{ id: "t1", name: "Kitchen", color: "#6b7280", memberCount: 3 }]);
    expect(result.members).toEqual([{ id: "p1", name: "A", email: "a@example.com" }]);
    expect(result.segmentCounts).toEqual({
      unpaidDues: 4,
      rvFeesOwed: 1,
      admins: 2,
      allMembers: 30,
      attendingBuildWeek: 7,
      needsTicket: 5,
      attendingSummerCamp: 9,
      hasntLoggedIn: null,
      outstandingRsvp: null,
      hasUnsignedDocuments: null,
    });
  });

  it("returns zero counts for an empty camp", async () => {
    const result = await getEmailComposerOptions("org-1");
    expect(result.segmentCounts).toMatchObject({ unpaidDues: 0, admins: 0, attendingSummerCamp: 0 });
    expect(result.tags).toEqual([]);
  });

  it("escapes LIKE wildcards in the member search", async () => {
    await getEmailComposerOptions("org-1", " 50%_off ");
    // The second query is the member search (tags are first).
    const { params } = whereAt(1);
    expect(params).toContain("%50\\%\\_off%");
  });
});
