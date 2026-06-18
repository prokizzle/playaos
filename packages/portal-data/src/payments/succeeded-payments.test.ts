import { describe, expect, it, vi } from "vitest";

const schemaMock = vi.hoisted(() => ({
  payments: {
    id: "payments.id",
    userId: "payments.userId",
    orgId: "payments.orgId",
    paymentStatus: "payments.paymentStatus",
  },
}));

const drizzleMock = vi.hoisted(() => ({
  and: vi.fn((...conds: unknown[]) => ({ type: "and", conds })),
  eq: vi.fn((left: unknown, right: unknown) => ({ type: "eq", left, right })),
  inArray: vi.fn((left: unknown, values: unknown) => ({ type: "inArray", left, values })),
}));

vi.mock("@playa-os/db/schema", () => schemaMock);
vi.mock("drizzle-orm", () => drizzleMock);
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import {
  hasSucceededPayment,
  PAYMENT_LOOKUP_DEGRADED_MESSAGE,
  tryUsersWithSucceededPayment,
  usersWithSucceededPayment,
} from "./succeeded-payments";

interface Row {
  id?: string;
  userId?: string | null;
}

// Real Promise (awaitable) with `.limit()` attached, so both `await where()` and
// `where().limit(1)` resolve without defining a `then` property.
function awaitableRows(rows: Row[]) {
  return Object.assign(Promise.resolve(rows), { limit: (n: number) => Promise.resolve(rows.slice(0, n)) });
}

function createDbMock(rows: Row[]) {
  const wheres: unknown[] = [];
  const select = vi.fn(() => ({
    from: () => ({
      where: (where: unknown) => {
        wheres.push(where);
        return awaitableRows(rows);
      },
    }),
  }));
  return { db: { select } as never, select, wheres };
}

function createFailingDbMock() {
  const select = vi.fn(() => ({
    from: () => ({
      where: () => {
        throw new Error("db unavailable");
      },
    }),
  }));
  return { db: { select } as never, select };
}

describe("hasSucceededPayment", () => {
  it("returns true when a succeeded payment exists, scoped to (userId, orgId, succeeded)", async () => {
    const { db, wheres } = createDbMock([{ id: "pay-1" }]);

    await expect(hasSucceededPayment(db, "user-1", "org-1")).resolves.toBe(true);

    expect(drizzleMock.eq).toHaveBeenCalledWith("payments.userId", "user-1");
    expect(drizzleMock.eq).toHaveBeenCalledWith("payments.orgId", "org-1");
    expect(drizzleMock.eq).toHaveBeenCalledWith("payments.paymentStatus", "succeeded");
    expect(wheres).toHaveLength(1);
  });

  it("returns false when no succeeded payment exists", async () => {
    const { db } = createDbMock([]);
    await expect(hasSucceededPayment(db, "user-1", "org-1")).resolves.toBe(false);
  });

  it("throws when the query fails", async () => {
    const { db } = createFailingDbMock();
    await expect(hasSucceededPayment(db, "user-1", "org-1")).rejects.toThrow("db unavailable");
  });
});

describe("usersWithSucceededPayment", () => {
  it("returns the set of users with a succeeded payment, dropping null userIds", async () => {
    const { db } = createDbMock([{ userId: "user-1" }, { userId: "user-2" }, { userId: null }]);

    const result = await usersWithSucceededPayment(db, ["user-1", "user-2", "user-3"], "org-1");

    expect(result).toEqual(new Set(["user-1", "user-2"]));
    expect(drizzleMock.inArray).toHaveBeenCalledWith("payments.userId", ["user-1", "user-2", "user-3"]);
  });

  it("returns an empty set without querying when userIds is empty", async () => {
    const { db, select } = createDbMock([]);

    const result = await usersWithSucceededPayment(db, [], "org-1");

    expect(result).toEqual(new Set());
    expect(select).not.toHaveBeenCalled();
  });

  it("throws when the query fails", async () => {
    const { db } = createFailingDbMock();
    await expect(usersWithSucceededPayment(db, ["user-1"], "org-1")).rejects.toThrow("db unavailable");
  });
});

describe("tryUsersWithSucceededPayment", () => {
  it("returns the users with no error on success", async () => {
    const { db } = createDbMock([{ userId: "user-1" }]);

    await expect(tryUsersWithSucceededPayment(db, ["user-1"], "org-1")).resolves.toEqual({
      users: new Set(["user-1"]),
      errorMessage: null,
      error: null,
    });
  });

  it("degrades to an empty set + message when the lookup fails", async () => {
    const { db } = createFailingDbMock();

    const result = await tryUsersWithSucceededPayment(db, ["user-1"], "org-1");

    expect(result.users).toEqual(new Set());
    expect(result.errorMessage).toBe(PAYMENT_LOOKUP_DEGRADED_MESSAGE);
    expect(result.error).toBeInstanceOf(Error);
  });
});
