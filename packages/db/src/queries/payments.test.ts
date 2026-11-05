import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPaymentsFindFirst,
  mockPaymentsFindMany,
  mockFeeAssignmentsFindFirst,
  mockFeeAssignmentsFindMany,
  mockDuesPaymentsFindMany,
  mockSelect,
  mockRls,
} = vi.hoisted(() => ({
  mockPaymentsFindFirst: vi.fn(),
  mockPaymentsFindMany: vi.fn(),
  mockFeeAssignmentsFindFirst: vi.fn(),
  mockFeeAssignmentsFindMany: vi.fn(),
  mockDuesPaymentsFindMany: vi.fn(),
  mockSelect: vi.fn(),
  // mockRls.mock.calls[i] gives [token, fn]; default impl runs fn against the
  // same `db` mock so RLS helpers transparently hit the existing findFirst/
  // findMany spies and assertions work the same way.
  mockRls: vi.fn(),
}));

vi.mock("../client", () => {
  const dbMock = {
    query: {
      payments: {
        findFirst: mockPaymentsFindFirst,
        findMany: mockPaymentsFindMany,
      },
      feeAssignments: {
        findFirst: mockFeeAssignmentsFindFirst,
        findMany: mockFeeAssignmentsFindMany,
      },
      duesPayments: {
        findMany: mockDuesPaymentsFindMany,
      },
    },
    select: mockSelect,
  };
  mockRls.mockImplementation((_token: unknown, fn: (tx: typeof dbMock) => unknown) => fn(dbMock));
  return {
    dbAdmin: dbMock,
    dbRls: { rls: mockRls },
  };
});

import { duesSummary, eventDuesSummary } from "../schema/views";
import {
  aggregateDuesByStatus,
  aggregateEventDuesByStatus,
  getDuesStatus,
  getFeeAssignment,
  getPaymentById,
  getPaymentByIdRls,
  getUserPaymentStatus,
  listDuesPayments,
  listDuesPaymentsRls,
  listDuesSummary,
  listEventDuesPayments,
  listEventMemberDuesStatus,
  listFeeAssignments,
  listPayments,
  listPaymentsRls,
  sumPaymentsForUser,
} from "./payments";

describe("payments queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getPaymentById delegates to payments.findFirst", async () => {
    mockPaymentsFindFirst.mockResolvedValue({ id: "pay-1", amount: "10" });
    const row = await getPaymentById("pay-1", "org-1");
    expect(row).toEqual({ id: "pay-1", amount: "10" });
    expect(mockPaymentsFindFirst).toHaveBeenCalledOnce();
  });

  it("listPayments applies optional filters", async () => {
    mockPaymentsFindMany.mockResolvedValue([]);
    await listPayments("org-1", { userId: "u1", paymentMethod: "card" });
    expect(mockPaymentsFindMany).toHaveBeenCalledOnce();
  });

  it("listPayments works with no filters", async () => {
    mockPaymentsFindMany.mockResolvedValue([]);
    await listPayments("org-1");
    expect(mockPaymentsFindMany).toHaveBeenCalledOnce();
  });

  it("sumPaymentsForUser returns amount rows", async () => {
    mockPaymentsFindMany.mockResolvedValue([{ amount: "5" }]);
    const rows = await sumPaymentsForUser("u1", "org-1");
    expect(rows).toEqual([{ amount: "5" }]);
  });

  it("getFeeAssignment delegates to feeAssignments.findFirst", async () => {
    mockFeeAssignmentsFindFirst.mockResolvedValue({ userId: "u1", year: 2026 });
    const row = await getFeeAssignment("u1", 2026, "org-1");
    expect(row).toEqual({ userId: "u1", year: 2026 });
  });

  it("listFeeAssignments applies optional filters", async () => {
    mockFeeAssignmentsFindMany.mockResolvedValue([]);
    await listFeeAssignments("org-1", { userId: "u1", year: 2026, feeTierId: "tier-1" });
    expect(mockFeeAssignmentsFindMany).toHaveBeenCalledOnce();
  });

  it("listFeeAssignments applies single optional filters", async () => {
    mockFeeAssignmentsFindMany.mockResolvedValue([]);
    await listFeeAssignments("org-1", { userId: "u1" });
    await listFeeAssignments("org-1", { year: 2025 });
    await listFeeAssignments("org-1", { feeTierId: "tier-x" });
    expect(mockFeeAssignmentsFindMany).toHaveBeenCalledTimes(3);
  });

  it("getUserPaymentStatus runs select/from/where", async () => {
    const rows = [{ userId: "u1", orgId: "org-1" }];
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve(rows),
      }),
    });
    const result = await getUserPaymentStatus("org-1", "u1", 2026);
    expect(result).toBe(rows);
    expect(mockSelect).toHaveBeenCalled();
  });

  it("getUserPaymentStatus narrows by org only or one optional dimension", async () => {
    const chain = {
      from: () => ({
        where: () => Promise.resolve([]),
      }),
    };
    mockSelect.mockReturnValue(chain);
    await getUserPaymentStatus("org-1");
    await getUserPaymentStatus("org-1", "u-only");
    await getUserPaymentStatus("org-1", undefined, 2024);
    expect(mockSelect).toHaveBeenCalledTimes(3);
  });

  it("listDuesPayments respects user and year filters", async () => {
    mockDuesPaymentsFindMany.mockResolvedValue([]);
    await listDuesPayments("org-1", { userId: "u1", year: 2026 });
    expect(mockDuesPaymentsFindMany).toHaveBeenCalledOnce();
  });

  it("listDuesPayments annualOnly keeps only the year-scoped (event_id IS NULL) lines", async () => {
    mockDuesPaymentsFindMany.mockResolvedValue([]);
    await listDuesPayments("org-1", { year: 2019, annualOnly: true });
    await listDuesPayments("org-1", { year: 2019 });
    const annual = new PgDialect().sqlToQuery(mockDuesPaymentsFindMany.mock.calls[0][0].where);
    expect(annual.sql).toContain('"dues_payments"."year" =');
    expect(annual.sql).toContain('"dues_payments"."event_id" is null');
    expect(annual.params).toEqual(["org-1", 2019]);
    const legacy = new PgDialect().sqlToQuery(mockDuesPaymentsFindMany.mock.calls[1][0].where);
    expect(legacy.sql).not.toContain("is null");
  });

  it("listDuesPayments treats explicit undefined filters like omitter (still org only)", async () => {
    mockDuesPaymentsFindMany.mockResolvedValue([]);
    await listDuesPayments("org-1", { userId: undefined, year: undefined });
    expect(mockDuesPaymentsFindMany).toHaveBeenCalledOnce();
  });

  it("listDuesSummary selects the event projection when only an event is supplied", async () => {
    const where = vi.fn().mockResolvedValue([]);
    const from = vi.fn().mockReturnValue({ where });
    mockSelect.mockReturnValue({ from });

    await listDuesSummary("org-1", { eventId: "event-1" });

    expect(from).toHaveBeenCalledWith(eventDuesSummary);
    expect(where).toHaveBeenCalledOnce();
  });

  it("listDuesSummary gives event identity precedence over a supplied year", async () => {
    const where = vi.fn().mockResolvedValue([]);
    const from = vi.fn().mockReturnValue({ where });
    mockSelect.mockReturnValue({ from });

    await listDuesSummary("org-1", { eventId: "event-1", year: 2027 });

    expect(from).toHaveBeenCalledWith(eventDuesSummary);
    expect(where).toHaveBeenCalledOnce();
  });

  it("listDuesSummary keeps year-only requests on the annual projection", async () => {
    const where = vi.fn().mockResolvedValue([]);
    const from = vi.fn().mockReturnValue({ where });
    mockSelect.mockReturnValue({ from });

    await listDuesSummary("org-1", { year: 2027 });

    expect(from).toHaveBeenCalledWith(duesSummary);
    expect(where).toHaveBeenCalledOnce();
  });

  it("getDuesStatus projects columns and filters", async () => {
    const projected = [{ userId: "u1", year: 2026, balance: "0" }];
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => ({ orderBy: () => Promise.resolve(projected) }),
      }),
    });
    const result = await getDuesStatus("org-1", { userId: "u1", year: 2026 });
    expect(result).toEqual(projected);
  });

  it("getDuesStatus applies org-only or single optional filter branches", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => ({ orderBy: () => Promise.resolve([]) }),
      }),
    });
    await getDuesStatus("org-1");
    await getDuesStatus("org-1", { userId: "u1" });
    await getDuesStatus("org-1", { year: 2027 });
    expect(mockSelect).toHaveBeenCalledTimes(3);
  });

  it("aggregateDuesByStatus groups by payment status", async () => {
    const agg = [{ paymentStatus: "paid", count: 2, totalBalance: "100" }];
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => ({
          groupBy: () => Promise.resolve(agg),
        }),
      }),
    });
    const result = await aggregateDuesByStatus("org-1");
    expect(result).toEqual(agg);
  });

  it("aggregateEventDuesByStatus groups the event view by event and payment status for one org", async () => {
    const agg = [{ eventId: "event-1", paymentStatus: "paid", count: 2, totalBalance: "0" }];
    const where = vi.fn();
    const groupBy = vi.fn(() => Promise.resolve(agg));
    mockSelect.mockReturnValue({
      from: () => ({
        where: (condition: unknown) => {
          where(condition);
          return { groupBy };
        },
      }),
    });
    await expect(aggregateEventDuesByStatus("org-1")).resolves.toEqual(agg);
    const { sql, params } = new PgDialect().sqlToQuery(where.mock.calls[0]?.[0]);
    expect(sql).toContain('"event_user_payment_status"."org_id" =');
    expect(params).toEqual(["org-1"]);
    expect(groupBy).toHaveBeenCalledWith(expect.anything(), expect.anything());
  });

  it("listEventMemberDuesStatus scopes the projection to one org and event", async () => {
    const rows = [{ orgId: "org-1", eventId: "event-1", userId: "u1" }];
    let whereCondition: Parameters<PgDialect["sqlToQuery"]>[0] | undefined;
    mockSelect.mockReturnValue({
      from: () => ({
        leftJoin: () => ({
          where: (condition: typeof whereCondition) => {
            whereCondition = condition;
            return { orderBy: () => Promise.resolve(rows) };
          },
        }),
      }),
    });

    const result = await listEventMemberDuesStatus("org-1", "event-1");

    expect(result).toEqual(rows);
    if (!whereCondition) throw new Error("Expected event scope filter");
    const query = new PgDialect().sqlToQuery(whereCondition);
    expect(query.sql).toContain('"event_member_dues_status"."org_id"');
    expect(query.sql).toContain('"event_member_dues_status"."event_id"');
    expect(query.params).toEqual(["org-1", "event-1"]);
  });

  it("listEventMemberDuesStatus checks login by the member's supabase_user_id, joined within the camp", async () => {
    let fields: Record<string, unknown> | undefined;
    let joinOn: unknown;
    mockSelect.mockImplementation((selected: Record<string, unknown>) => {
      fields = selected;
      return {
        from: () => ({
          leftJoin: (_table: unknown, on: unknown) => {
            joinOn = on;
            return { where: () => ({ orderBy: () => Promise.resolve([]) }) };
          },
        }),
      };
    });

    await listEventMemberDuesStatus("org-1", "event-1");

    if (!fields) throw new Error("Expected explicit select fields");
    const hasLoggedIn = new PgDialect().sqlToQuery(fields.hasLoggedIn as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(hasLoggedIn.sql).toBe(
      'COALESCE(public.has_user_logged_in("event_member_dues_status_member"."supabase_user_id"), false)',
    );
    const join = new PgDialect().sqlToQuery(joinOn as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(join.sql).toContain('"event_member_dues_status_member"."id" = "event_member_dues_status"."user_id"');
    expect(join.sql).toContain('"event_member_dues_status_member"."org_id" = "event_member_dues_status"."org_id"');
    expect(Object.keys(fields)).toEqual(
      expect.arrayContaining(["eventId", "participationStatus", "hasPaidBaseDues", "totalPaid", "hasLoggedIn"]),
    );
    mockSelect.mockReset();
  });

  it("listEventDuesPayments scopes line items and joins metadata without selecting the shared payment amount", async () => {
    const rows = [{ id: "line-1", eventId: "event-1", total: "40", paymentStatus: "succeeded" }];
    let whereCondition: Parameters<PgDialect["sqlToQuery"]>[0] | undefined;
    let paymentJoin: Parameters<PgDialect["sqlToQuery"]>[0] | undefined;
    let profileJoin: Parameters<PgDialect["sqlToQuery"]>[0] | undefined;
    let payerJoin: Parameters<PgDialect["sqlToQuery"]>[0] | undefined;
    const orderBy = vi.fn().mockResolvedValue(rows);
    mockSelect.mockReturnValue({
      from: () => ({
        innerJoin: (_table: unknown, condition: typeof paymentJoin) => {
          paymentJoin = condition;
          return {
            leftJoin: (_profileTable: unknown, profileCondition: typeof profileJoin) => {
              profileJoin = profileCondition;
              return {
                leftJoin: (_payerTable: unknown, payerCondition: typeof payerJoin) => {
                  payerJoin = payerCondition;
                  return {
                    where: (condition: typeof whereCondition) => {
                      whereCondition = condition;
                      return { orderBy };
                    },
                  };
                },
              };
            },
          };
        },
      }),
    });

    const result = await listEventDuesPayments("org-1", "event-1", { userId: "member-1", duesType: "base_dues" });

    expect(result).toEqual(rows);
    const projection = mockSelect.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(projection).toHaveProperty("total");
    expect(projection).toHaveProperty("userId");
    expect(projection).toHaveProperty("paidByName");
    expect(projection).not.toHaveProperty("amount");
    expect(projection).not.toHaveProperty("paymentAmount");
    if (!paymentJoin || !profileJoin || !payerJoin || !whereCondition) {
      throw new Error("Expected org-scoped joins and filters");
    }

    const dialect = new PgDialect();
    const paymentJoinQuery = dialect.sqlToQuery(paymentJoin);
    expect(paymentJoinQuery.sql).toContain('"payments"."org_id"');
    expect(paymentJoinQuery.params).toContain("org-1");
    const profileJoinQuery = dialect.sqlToQuery(profileJoin);
    expect(profileJoinQuery.sql).toContain('"profiles"."org_id"');
    expect(profileJoinQuery.params).toContain("org-1");
    const payerJoinQuery = dialect.sqlToQuery(payerJoin);
    expect(payerJoinQuery.sql).toContain('"event_dues_payment_payer"."org_id"');
    expect(payerJoinQuery.params).toContain("org-1");
    const whereQuery = dialect.sqlToQuery(whereCondition);
    expect(whereQuery.sql).toContain('"dues_payments"."org_id"');
    expect(whereQuery.sql).toContain('"dues_payments"."event_id"');
    expect(whereQuery.sql).toContain('"dues_payments"."user_id"');
    expect(whereQuery.sql).toContain('"dues_payments"."dues_type"');
    expect(whereQuery.params).toEqual(["org-1", "event-1", "member-1", "base_dues"]);
    expect(orderBy).toHaveBeenCalledOnce();
  });

  // ---------------------------------------------------------------------------
  // RLS helpers — verify the wrappers build the right token and delegate to
  // the same Drizzle query surface as their admin-client equivalents. The
  // real RLS enforcement is exercised in the integration test (skipped in CI
  // without DATABASE_URL_RLS) — this just covers the helper code paths.
  // ---------------------------------------------------------------------------

  it("getPaymentByIdRls builds the token from ctx and delegates to findFirst", async () => {
    mockPaymentsFindFirst.mockResolvedValue({ id: "pay-1", amount: "10" });
    const row = await getPaymentByIdRls("pay-1", { supabaseUserId: "supabase-1", orgId: "org-1" });
    expect(row).toEqual({ id: "pay-1", amount: "10" });
    expect(mockRls).toHaveBeenCalledOnce();
    const [token] = mockRls.mock.calls[0];
    expect(token).toEqual({
      sub: "supabase-1",
      org_id: "org-1",
      role: "authenticated",
    });
    expect(mockPaymentsFindFirst).toHaveBeenCalledOnce();
  });

  it("listPaymentsRls passes filters through and delegates to findMany", async () => {
    mockPaymentsFindMany.mockResolvedValue([]);
    await listPaymentsRls({ supabaseUserId: "supabase-1", orgId: "org-1" }, { userId: "u1" });
    expect(mockRls).toHaveBeenCalledOnce();
    expect(mockPaymentsFindMany).toHaveBeenCalledOnce();
  });

  it("listPaymentsRls works with no filters", async () => {
    mockPaymentsFindMany.mockResolvedValue([]);
    await listPaymentsRls({ supabaseUserId: "supabase-1", orgId: "org-1" });
    expect(mockRls).toHaveBeenCalledOnce();
    expect(mockPaymentsFindMany).toHaveBeenCalledOnce();
  });

  it("listDuesPaymentsRls passes filters through and delegates to duesPayments.findMany", async () => {
    mockDuesPaymentsFindMany.mockResolvedValue([]);
    await listDuesPaymentsRls({ supabaseUserId: "supabase-1", orgId: "org-1" }, { userId: "u1", year: 2099 });
    expect(mockRls).toHaveBeenCalledOnce();
    expect(mockDuesPaymentsFindMany).toHaveBeenCalledOnce();
    // Filters present → a `where` clause must have been built. Without this,
    // the test would still pass if the helper silently dropped filters.
    const [query] = mockDuesPaymentsFindMany.mock.calls[0] as [{ where?: unknown }];
    expect(query.where).toBeDefined();
  });

  it("listDuesPaymentsRls works with no filters", async () => {
    mockDuesPaymentsFindMany.mockResolvedValue([]);
    await listDuesPaymentsRls({ supabaseUserId: "supabase-1", orgId: "org-1" });
    expect(mockRls).toHaveBeenCalledOnce();
    expect(mockDuesPaymentsFindMany).toHaveBeenCalledOnce();
    // No filters → `where` must be undefined (Drizzle would AND a wrapping
    // boolean otherwise; we keep the call shape minimal).
    const [query] = mockDuesPaymentsFindMany.mock.calls[0] as [{ where?: unknown }];
    expect(query.where).toBeUndefined();
  });
});
