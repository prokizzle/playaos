import { mapColumnsInSQLToAlias, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSheltersFindFirst,
  mockSheltersFindMany,
  mockShelterAssignmentsFindFirst,
  mockShelterAssignmentsFindMany,
  mockSelect,
} = vi.hoisted(() => ({
  mockSheltersFindFirst: vi.fn(),
  mockSheltersFindMany: vi.fn(),
  mockShelterAssignmentsFindFirst: vi.fn(),
  mockShelterAssignmentsFindMany: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      shelters: {
        findFirst: mockSheltersFindFirst,
        findMany: mockSheltersFindMany,
      },
      shelterAssignments: {
        findFirst: mockShelterAssignmentsFindFirst,
        findMany: mockShelterAssignmentsFindMany,
      },
    },
    select: mockSelect,
  },
}));

import {
  getRvAmperageTotals,
  getShelterAssignment,
  getShelterById,
  getShelterByOwnerId,
  getShelterOccupancy,
  getShelterTypeDistribution,
  listAdminShelters,
  listEventShelters,
  listShelterAssignments,
  listShelters,
} from "./shelters";

describe("shelters queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getShelterById delegates to shelters.findFirst", async () => {
    mockSheltersFindFirst.mockResolvedValue({ id: "s1", name: "A", year: 2026 });
    const row = await getShelterById("s1", "org-1");
    expect(row).toEqual({ id: "s1", name: "A", year: 2026 });
  });

  it("getShelterByOwnerId adds year filter when provided", async () => {
    mockSheltersFindFirst.mockResolvedValue({ id: "s1" });
    await getShelterByOwnerId("owner-1", "org-1", { year: 2026 });
    expect(mockSheltersFindFirst).toHaveBeenCalledOnce();
  });

  it("getShelterByOwnerId works without year", async () => {
    mockSheltersFindFirst.mockResolvedValue(undefined);
    await getShelterByOwnerId("owner-1", "org-1");
    expect(mockSheltersFindFirst).toHaveBeenCalledOnce();
  });

  it("listShelters applies filters", async () => {
    mockSheltersFindMany.mockResolvedValue([]);
    await listShelters("org-1", { ownerId: "o1", shelterType: "tent", year: 2026 });
    expect(mockSheltersFindMany).toHaveBeenCalledOnce();
  });

  it("listEventShelters scopes to the org and one event, not the annual rows", async () => {
    mockSheltersFindMany.mockResolvedValue([{ id: "s1", eventId: "event-1", year: null }]);
    const rows = await listEventShelters("org-1", "event-1", { ownerId: "o1" });
    expect(rows).toEqual([{ id: "s1", eventId: "event-1", year: null }]);
    const { sql, params } = new PgDialect().sqlToQuery(mockSheltersFindMany.mock.calls[0]?.[0].where);
    expect(sql).toContain('"shelters"."event_id" =');
    expect(sql).not.toContain('"shelters"."event_id" is null');
    expect(params).toEqual(["org-1", "event-1", "o1"]);
  });

  it("listShelters works with no filters or single filter fields", async () => {
    mockSheltersFindMany.mockResolvedValue([]);
    await listShelters("org-1");
    await listShelters("org-1", { ownerId: "o1" });
    await listShelters("org-1", { shelterType: "rv" });
    await listShelters("org-1", { year: 2025 });
    expect(mockSheltersFindMany).toHaveBeenCalledTimes(4);
  });

  it("listAdminShelters pages shelters before loading org-scoped assignments", async () => {
    let query = 0;
    const shelterRows = [{ id: "s1", orgId: "org-1", ownerName: "Owner", name: "Big Tent" }];
    const assignmentRows = [
      { id: "a1", shelterId: "s1", userId: "u1", memberId: "u1", memberName: "Member", status: "confirmed" },
    ];
    const joins: unknown[][] = [];
    const whereConditions: unknown[] = [];
    mockSelect.mockImplementation(() => {
      query += 1;
      const result = query === 1 ? shelterRows : assignmentRows;
      const builder: Record<string, unknown> = {
        from: vi.fn(() => builder),
        leftJoin: vi.fn((...args: unknown[]) => {
          joins.push(args);
          return builder;
        }),
        where: vi.fn((condition: unknown) => {
          whereConditions.push(condition);
          return builder;
        }),
        orderBy: vi.fn(() => (query === 1 ? builder : Promise.resolve(result))),
        limit: vi.fn(() => builder),
        offset: vi.fn(() => Promise.resolve(result)),
      };
      return builder;
    });

    await expect(listAdminShelters("org-1", { year: 2026, limit: 20, offset: 40 })).resolves.toMatchObject([
      {
        id: "s1",
        ownerName: "Owner",
        members: [{ id: "a1", userId: "u1", member: { id: "u1", name: "Member" } }],
      },
    ]);
    expect(mockSelect).toHaveBeenCalledTimes(2);
    expect(joins).toHaveLength(2);

    const dialect = new PgDialect();
    const compiledJoins = joins.map(([, condition]) =>
      dialect.sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]),
    );
    const compiledWheres = whereConditions.map((condition) =>
      dialect.sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]),
    );
    expect(compiledJoins[0].sql).toContain('"profiles"."org_id"');
    expect(compiledJoins[1].sql).toContain('"profiles"."org_id"');
    expect(compiledWheres[0].sql).toContain('"shelters"."org_id"');
    expect(compiledWheres[0].params).toContain("org-1");
    expect(compiledWheres[1].sql).toContain('"shelter_assignments"."org_id"');
    expect(compiledWheres[1].params).toContain("org-1");
  });

  it("getShelterAssignment delegates to shelterAssignments.findFirst", async () => {
    mockShelterAssignmentsFindFirst.mockResolvedValue({ userId: "u1" });
    const row = await getShelterAssignment("u1", "org-1");
    expect(row).toEqual({ userId: "u1" });
  });

  it("listShelterAssignments applies filters", async () => {
    mockShelterAssignmentsFindMany.mockResolvedValue([]);
    await listShelterAssignments("org-1", { shelterId: "s1", userId: "u1" });
    expect(mockShelterAssignmentsFindMany).toHaveBeenCalledOnce();
  });

  it("listShelterAssignments works with no filters or a single filter", async () => {
    mockShelterAssignmentsFindMany.mockResolvedValue([]);
    await listShelterAssignments("org-1");
    await listShelterAssignments("org-1", { shelterId: "s1" });
    await listShelterAssignments("org-1", { userId: "u1" });
    expect(mockShelterAssignmentsFindMany).toHaveBeenCalledTimes(3);
  });

  it("getShelterOccupancy selects from view with optional shelterId", async () => {
    const rows = [{ shelterId: "s1" }];
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve(rows),
      }),
    });
    await expect(getShelterOccupancy("org-1", "s1")).resolves.toBe(rows);
  });

  it("getShelterOccupancy works without shelterId", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve([]),
      }),
    });
    await getShelterOccupancy("org-1");
    expect(mockSelect).toHaveBeenCalled();
  });

  it("getRvAmperageTotals selects from rv totals", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve([{ orgId: "org-1" }]),
      }),
    });
    const r = await getRvAmperageTotals("org-1");
    expect(r).toEqual([{ orgId: "org-1" }]);
  });

  it("getShelterTypeDistribution selects distribution rows", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve([{ shelterType: "rv" }]),
      }),
    });
    const r = await getShelterTypeDistribution("org-1");
    expect(r).toEqual([{ shelterType: "rv" }]);
  });

  it("event-scoped reads filter on the event id, never the year, so same-year events never mix", async () => {
    const dialect = new PgDialect();
    const whereOf = (mock: ReturnType<typeof vi.fn>) =>
      dialect.sqlToQuery(mock.mock.calls[0][0].where as Parameters<PgDialect["sqlToQuery"]>[0]);
    mockSheltersFindMany.mockResolvedValue([{ id: "s1", year: null, eventId: "event-a" }]);
    const rows = await listShelters("org-1", { year: 2027, eventId: "event-a" });
    expect(rows).toEqual([{ id: "s1", year: 2027, eventId: "event-a" }]);
    const shelterQuery = whereOf(mockSheltersFindMany);
    expect(shelterQuery.params).toEqual(expect.arrayContaining(["org-1", "event-a"]));
    expect(shelterQuery.params).not.toContain(2027);

    mockShelterAssignmentsFindFirst.mockResolvedValue(undefined);
    await getShelterAssignment("u1", "org-1", { eventId: "event-a", year: 2027 });
    const assignmentQuery = whereOf(mockShelterAssignmentsFindFirst);
    expect(assignmentQuery.params).toEqual(expect.arrayContaining(["u1", "org-1", "event-a"]));
    expect(assignmentQuery.params).not.toContain(2027);
  });

  it("an annual assignment read with a year matches only that year's annual shelters", async () => {
    const dialect = new PgDialect();
    mockShelterAssignmentsFindFirst.mockResolvedValue(undefined);
    await getShelterAssignment("u1", "org-1", { year: 2025 });
    const query = dialect.sqlToQuery(
      mockShelterAssignmentsFindFirst.mock.calls[0][0].where as Parameters<PgDialect["sqlToQuery"]>[0],
    );
    expect(query.sql).toContain('"shelter_assignments"."event_id" is null');
    expect(query.sql).toMatch(/"shelter_assignments"\."shelter_id" in \(select "id" from "shelters" where/);
    expect(query.sql).toContain('"shelters"."event_id" is null');
    expect(query.params).toEqual(expect.arrayContaining(["u1", "org-1", 2025]));
  });

  it("the annual year subquery survives the relational builder's root-alias rewrite", async () => {
    mockShelterAssignmentsFindFirst.mockResolvedValue(undefined);
    await getShelterAssignment("u1", "org-1", { year: 2025 });
    // findFirst maps every column in the where clause to the root table alias before compiling.
    const aliased = mapColumnsInSQLToAlias(
      mockShelterAssignmentsFindFirst.mock.calls[0][0].where as SQL,
      "shelterAssignments",
    );
    const query = new PgDialect().sqlToQuery(aliased);
    expect(query.sql).toMatch(/"shelterAssignments"\."shelter_id" in \(select "id" from "shelters" where/);
    expect(query.sql).toContain('"shelters"."year" = ');
    expect(query.sql).not.toContain('"shelterAssignments"."year"');
  });

  it("annual reads exclude event rows", async () => {
    mockSheltersFindMany.mockResolvedValue([]);
    await listShelters("org-1", { year: 2027 });
    const query = new PgDialect().sqlToQuery(
      mockSheltersFindMany.mock.calls[0][0].where as Parameters<PgDialect["sqlToQuery"]>[0],
    );
    expect(query.sql).toContain('"event_id" is null');
    expect(query.params).toContain(2027);
  });
});
