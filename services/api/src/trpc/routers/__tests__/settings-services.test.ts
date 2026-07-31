/**
 * Regression tests for settings.services camp-service CRUD after the Drizzle port (#1618).
 * The router must stamp orgId on create and scope update/delete by (id, orgId) so one camp
 * cannot mutate another camp's services.
 */

import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TRPCContext } from "../../context";
import { settingsRouter } from "../settings";

/**
 * Renders a Drizzle predicate to real SQL + params.
 *
 * Asserting only that `.where()` was CALLED is vacuous for this PR's entire purpose: a router
 * that dropped `eq(campServices.orgId, ctx.orgId)` would still call `.where()` and still pass,
 * while letting one camp mutate another camp's services. So the predicate itself is inspected.
 *
 * JSON.stringify is not an option here — a Drizzle predicate holds a circular PgTable <-> PgColumn
 * reference and throws. Rendering through the dialect is both non-circular and closer to the
 * thing that actually matters: the SQL that reaches Postgres.
 */
const dialect = new PgDialect();
function renderWhere(mock: ReturnType<typeof vi.fn>) {
  const predicate = mock.mock.calls[0]?.[0];
  if (!predicate) throw new Error("where() was never called, so there is no predicate to inspect");
  const query = dialect.sqlToQuery(predicate);
  return { sql: query.sql, params: query.params };
}

const ORG_ID = "22222222-2222-4222-8222-222222222222";

const insertValues = vi.fn().mockResolvedValue(undefined);
const updateSet = vi.fn();
const updateWhere = vi.fn().mockResolvedValue(undefined);
const deleteWhere = vi.fn().mockResolvedValue(undefined);

const dbAdmin = {
  insert: vi.fn(() => ({ values: insertValues })),
  update: vi.fn(() => ({
    set: (payload: Record<string, unknown>) => {
      updateSet(payload);
      return { where: updateWhere };
    },
  })),
  delete: vi.fn(() => ({ where: deleteWhere })),
} as unknown as TRPCContext["dbAdmin"];

function makeCaller(orgId = ORG_ID) {
  const ctx = {
    dbAdmin,
    user: { sub: "sb-user", email: "admin@test.com", role: "admin", profileId: "profile-1" },
    orgId,
    profileId: "profile-1",
  } as unknown as TRPCContext;
  return settingsRouter.createCaller(ctx);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("settings.services (camp services Drizzle CRUD)", () => {
  it("create stamps orgId and derives slug from name when slug is omitted", async () => {
    const caller = makeCaller();

    await caller.services.create({
      name: "Coffee & Tea Bar!",
      sortOrder: 2,
      hasShifts: true,
    });

    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: ORG_ID,
        name: "Coffee & Tea Bar!",
        slug: "coffee_tea_bar",
        sortOrder: 2,
        hasShifts: true,
        isActive: true,
        description: null,
        navLabel: null,
      }),
    );
  });

  it("create uses a trimmed custom slug when provided", async () => {
    const caller = makeCaller();

    await caller.services.create({
      name: "Kitchen",
      slug: "  custom_slug  ",
    });

    expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({ slug: "custom_slug" }));
  });

  it("update applies partial fields and sets updatedAt", async () => {
    const caller = makeCaller();

    await caller.services.update({
      id: "svc-1",
      name: "Renamed",
      isActive: false,
    });

    expect(updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Renamed",
        isActive: false,
        updatedAt: expect.any(String),
      }),
    );
    expect(updateWhere).toHaveBeenCalledTimes(1);

    // The tenant guard, asserted on the generated SQL rather than on "a mock was called".
    const { sql, params } = renderWhere(updateWhere);
    expect(sql).toMatch(/"id"\s*=/);
    expect(sql, "update must be scoped by org_id or one camp can rename another camp's service").toMatch(
      /"org_id"\s*=/,
    );
    expect(params).toEqual(["svc-1", ORG_ID]);
  });

  it("update skips the database when no mutable fields are provided", async () => {
    const caller = makeCaller();

    await caller.services.update({ id: "svc-1" });

    expect(updateSet).not.toHaveBeenCalled();
    expect(updateWhere).not.toHaveBeenCalled();
  });

  it("delete is scoped by BOTH id and org_id", async () => {
    const caller = makeCaller();

    await caller.services.delete({ id: "svc-9" });

    expect(deleteWhere).toHaveBeenCalledTimes(1);

    // Unscoped delete is the worst case of the three: one camp could delete another's services.
    const { sql, params } = renderWhere(deleteWhere);
    expect(sql).toMatch(/"id"\s*=/);
    expect(sql, "delete must be scoped by org_id or one camp can delete another camp's service").toMatch(
      /"org_id"\s*=/,
    );
    expect(params).toEqual(["svc-9", ORG_ID]);
  });
});
