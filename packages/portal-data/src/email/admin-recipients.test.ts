import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  results: [] as unknown[][],
  calls: [] as { method: string; args: unknown[] }[],
  activeYear: vi.fn(),
  activeYearRow: vi.fn(),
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
vi.mock("../queries/active-year", () => ({ getActiveCampYear: m.activeYear, getActiveYear: m.activeYearRow }));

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
  m.activeYearRow.mockReset().mockResolvedValue({ year: 2030 });
});

describe("getEmailRecipients", () => {
  it("bounds the database audience read and excludes blank emails before the limit", async () => {
    m.results.push([{ id: "p1", name: "Member", email: "member@example.com" }]);
    await expect(getEmailRecipients("org-1", {}, 5_001, null)).resolves.toHaveLength(1);
    expect(m.calls.find((call) => call.method === "limit")?.args).toEqual([5_001]);
    expect(whereAt().sql.toLowerCase()).toContain("nullif(btrim(");
    expect(whereAt().sql.toLowerCase()).toContain("is not null");
  });

  it("targets explicit member ids within the camp and ignores the other filters", async () => {
    m.results.push([{ id: "p1", name: "A", email: "a@example.com" }]);
    await getEmailRecipients("org-1", { memberIds: ["p1"], status: ["active"], isAttending: true }, undefined, null);
    const { sql, params } = whereAt();
    expect(sql).toContain('"profiles"."org_id" = $1');
    expect(sql).toContain('"profiles"."id" in ($2)');
    expect(sql).not.toContain('"profiles"."status"');
    expect(params).toEqual(["org-1", "p1"]);
    expect(m.activeYear).not.toHaveBeenCalled();
  });

  it("scopes status, role and tag filters to the camp", async () => {
    await getEmailRecipients("org-1", { status: ["active"], roles: ["admin"], tagIds: ["t1"] }, undefined, null);
    const { sql, params } = whereAt();
    expect(sql).toContain('"profiles"."status" in');
    expect(sql).toContain('"profiles"."role" in');
    // The tag subquery is tenant-scoped, not just keyed by tag id.
    expect(sql).toMatch(/"member_tag_assignments"\."org_id" = \$\d+/);
    expect(params).toEqual(expect.arrayContaining(["org-1", "active", "admin", "t1"]));
    expect(m.activeYear).not.toHaveBeenCalled();
  });

  it("reads payment and attendance for the scope's year, negating attendance when false", async () => {
    await getEmailRecipients("org-1", { paymentStatus: ["unpaid"], isAttending: false, isBuildWeek: true }, undefined, {
      year: 2030,
    });
    expect(m.activeYear).not.toHaveBeenCalled();
    const { sql, params } = whereAt();
    // Payment status is computed for the resolved year, not read from the active-year-only view.
    expect(sql).toContain('public.get_payment_status("profiles"."id", $2::int) in ($3)');
    expect(sql).not.toContain("user_payment_status");
    expect(sql).toContain("not (exists(select 1 from");
    expect(sql).toContain("'attending'");
    expect(sql).toContain('"member_camp_years"."is_build_week" =');
    expect(params).toEqual(expect.arrayContaining(["org-1", 2030, "unpaid", true]));
  });

  it("refuses a year-dependent filter without a scope instead of guessing the active year", async () => {
    await expect(getEmailRecipients("org-1", { paymentStatus: ["unpaid"] }, undefined, null)).rejects.toMatchObject({
      code: "validation",
      message: "Choose an event or camp year for this filter",
    });
    expect(m.activeYear).not.toHaveBeenCalled();
    expect(m.calls).toEqual([]);
  });

  it("drops recipients with a blank or missing email", async () => {
    m.results.push([
      { id: "p1", name: "A", email: "a@example.com" },
      { id: "p2", name: "B", email: "  " },
      { id: "p3", name: "C", email: null },
    ]);
    await expect(getEmailRecipients("org-1", {}, undefined, null)).resolves.toEqual([
      { id: "p1", name: "A", email: "a@example.com" },
    ]);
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
    const result = await getEmailComposerOptions("org-1", undefined, { year: 2030 });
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
    const result = await getEmailComposerOptions("org-1", undefined, { year: 2030 });
    expect(result.segmentCounts).toMatchObject({ unpaidDues: 0, admins: 0, attendingSummerCamp: 0 });
    expect(result.tags).toEqual([]);
  });

  it("escapes LIKE wildcards in the member search", async () => {
    await getEmailComposerOptions("org-1", " 50%_off ", { year: 2030 });
    // The second query is the member search (tags are first).
    const { params } = whereAt(1);
    expect(params).toContain("%50\\%\\_off%");
  });
});

describe("event audience scope (ADR-132)", () => {
  const EVENT = "33333333-3333-4333-8333-333333333333";

  it("filters payment, attendance and build crew by the event's participants, not the year", async () => {
    await getEmailRecipients("org-1", { paymentStatus: ["unpaid"], isAttending: true, isBuildWeek: true }, undefined, {
      year: 2031,
      eventId: EVENT,
    });
    expect(m.activeYear).not.toHaveBeenCalled();
    const { sql, params } = whereAt();
    expect(sql).toContain('"event_user_payment_status"."event_id" =');
    expect(sql).toContain('"event_participations"."event_id" =');
    expect(sql).toContain('"camp_participation_details"."is_build_crew" =');
    expect(sql).not.toContain("member_camp_years");
    expect(sql).not.toContain('"user_payment_status"');
    expect(params).toEqual(expect.arrayContaining(["org-1", EVENT, "unpaid", true]));
    expect(params).not.toContain(2031);
  });

  it("limits an event audience to its participants even with no year-dependent filter", async () => {
    await getEmailRecipients("org-1", { roles: ["admin"] }, undefined, { year: 2031, eventId: EVENT });
    const { sql, params } = whereAt();
    expect(sql).toContain('"profiles"."role" in');
    expect(sql).toContain('"event_participations"."event_id" =');
    expect(sql).toContain('"event_participations"."status" in');
    expect(params).toEqual(expect.arrayContaining(["org-1", EVENT, "admin"]));
  });

  it("limits member IDs and non-attendance to the event's participants", async () => {
    await getEmailRecipients("org-1", { memberIds: ["p1"] }, undefined, { year: 2031, eventId: EVENT });
    const ids = whereAt();
    expect(ids.sql).toContain('"profiles"."id" in');
    expect(ids.sql).toContain('"event_participations"."event_id" =');
    m.calls = [];
    await getEmailRecipients("org-1", { isAttending: false }, undefined, { year: 2031, eventId: EVENT });
    const notAttending = whereAt();
    // A participation is required outside the negated attendance check, so non-participants never match.
    expect(notAttending.sql).toMatch(/and exists\(select 1 from "event_participations" where .* and not \(exists/);
  });

  it("evaluates a non-active annual year's payment status", async () => {
    await getEmailRecipients("org-1", { paymentStatus: ["unpaid"] }, undefined, { year: 2027 });
    const { sql, params } = whereAt();
    expect(sql).toContain("public.get_payment_status(");
    expect(params).toEqual(["org-1", 2027, "unpaid"]);
  });

  it("uses an explicit annual year instead of the active year", async () => {
    await getEmailRecipients("org-1", { isAttending: true }, undefined, { year: 2028 });
    expect(m.activeYear).not.toHaveBeenCalled();
    expect(whereAt().params).toEqual(expect.arrayContaining(["org-1", 2028]));
  });

  it("counts dues and camp details for the event only", async () => {
    m.results.push(
      [],
      [],
      [{ unpaid: 2, rv: 0 }],
      [{ admins: 1, active: 9 }],
      [{ build: 3, ticket: 4 }],
      [{ count: 1 }],
    );
    const result = await getEmailComposerOptions("org-1", undefined, { year: 2031, eventId: EVENT });
    expect(m.activeYear).not.toHaveBeenCalled();
    expect(result.segmentCounts).toMatchObject({ unpaidDues: 2, attendingBuildWeek: 3, needsTicket: 4 });
    const duesWhere = whereAt(2);
    expect(duesWhere.sql).toContain('"event_member_dues_status"."event_id" =');
    expect(duesWhere.sql).toContain('"event_member_dues_status"."participation_status" in');
    expect(duesWhere.params).toEqual(["org-1", EVENT, "pending", "confirmed", "waitlisted", "legacy_unknown"]);
    const detailWhere = whereAt(4);
    expect(detailWhere.sql).toContain('"event_participations"."event_id" =');
    expect(detailWhere.params).toEqual(expect.arrayContaining(["org-1", EVENT]));
  });

  it("reports dues as unknown for a non-active annual year instead of the active year's", async () => {
    m.results.push([], [], [{ admins: 1, active: 9 }], [{ build: 2, ticket: 1 }], [{ count: 0 }]);
    const result = await getEmailComposerOptions("org-1", undefined, { year: 2027 });
    expect(result.segmentCounts).toMatchObject({ unpaidDues: null, rvFeesOwed: null, attendingBuildWeek: 2 });
  });

  it("counts annual dues for the active camp year", async () => {
    m.results.push(
      [],
      [],
      [{ unpaid: 5, rv: 2 }],
      [{ admins: 1, active: 9 }],
      [{ build: 2, ticket: 1 }],
      [{ count: 0 }],
    );
    const result = await getEmailComposerOptions("org-1", undefined, { year: 2030 });
    expect(result.segmentCounts).toMatchObject({ unpaidDues: 5, rvFeesOwed: 2 });
  });

  it("reports year-dependent counts as unknown when no camp year is configured", async () => {
    m.results.push([], [], [{ admins: 1, active: 9 }]);
    const result = await getEmailComposerOptions("org-1", undefined, null);
    expect(m.activeYear).not.toHaveBeenCalled();
    expect(result.segmentCounts).toMatchObject({
      admins: 1,
      allMembers: 9,
      unpaidDues: null,
      rvFeesOwed: null,
      attendingBuildWeek: null,
      needsTicket: null,
      attendingSummerCamp: null,
    });
  });
});
