import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tier 2 coverage (PLA-211): bike inventory mutations run on `dbAdmin` (RLS
 * bypassed) inside transactions with state guards. Every lookup, update and
 * `.set` payload is captured so the org scope and the stock guards are asserted,
 * not assumed — a partial run would leave inventory + rentals inconsistent.
 *
 * Event scope (ADR-132, playa-0i3qp.11.2.13): checkout and return re-authorize the
 * rendered scope token and add the rental scope condition to the rental lookup AND
 * the rental update, so an event-A token cannot touch event B's rental by id.
 * Checkout uses default write access (archived refused); return is reconciliation
 * and resolves with `{ access: "read" }`.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
  orgId?: string;
  scope?: unknown;
}

const TOKEN = "event-a";
const EVENT_SCOPE = { kind: "event", event: { id: "event-a", name: "Event A" }, year: 2026 };

const h = vi.hoisted(() => {
  const state = {
    returningQueue: [] as unknown[][],
    updateWheres: [] as unknown[],
    updateSets: [] as unknown[],
    rentalWheres: [] as unknown[],
    insertValues: vi.fn(),
    rentalFindFirst: vi.fn(),
  };

  const tx = {
    query: {
      bikeRentals: {
        findFirst: (args: { where: unknown }) => {
          state.rentalWheres.push(args.where);
          return state.rentalFindFirst(args);
        },
      },
    },
    update: () => ({
      set: (values: unknown) => {
        state.updateSets.push(values);
        return {
          where: (cond: unknown) => {
            state.updateWheres.push(cond);
            return { returning: () => Promise.resolve(state.returningQueue.shift() ?? []) };
          },
        };
      },
    }),
  };

  return {
    state,
    tx,
    mockTransaction: vi.fn(async (fn: (t: unknown) => Promise<void>) => fn(tx)),
    mockInsert: vi.fn(() => ({ values: state.insertValues })),
    mockUpdateSet: vi.fn(),
    mockUpdateWhere: vi.fn().mockResolvedValue(undefined),
    mockRequireAdminContext: vi.fn(),
    mockRequireOrgContext: vi.fn(),
    mockResolveScope: vi.fn(),
    mockTrack: vi.fn().mockResolvedValue(undefined),
    mockAdminBikes: vi.fn(),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
}));

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: h.mockTransaction,
    insert: h.mockInsert,
    update: () => ({ set: h.mockUpdateSet }),
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveScope }));
// The real condition's SQL is pinned in packages/portal-data/src/members/bike-rental-scope.test.ts; here a marker proves where it lands.
vi.mock("@playa-os/portal-data/members/bike-rental-scope", () => ({
  bikeRentalScopeCondition: (orgId: string, scope: unknown): Condition => ({ type: "scope", orgId, scope }),
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminBikes: h.mockAdminBikes } }));
vi.mock("@playa-os/portal-data/analytics", () => ({
  track: h.mockTrack,
  EVENTS: new Proxy({}, { get: (_t, k) => String(k) }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { EventReadOnlyError, ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { addBikeToInventory, checkoutBike, returnBike, updateBikeStatus } from "./actions";

/** True when the condition tree contains exactly `eq(left, right)` — proves the
 *  value is bound to the intended COLUMN, not merely present somewhere. */
function hasEq(condition: unknown, left: string, right: unknown): boolean {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return false;
  if (c.type === "and") return (c.conditions ?? []).some((sub) => hasEq(sub, left, right));
  return c.type === "eq" && c.left === left && c.right === right;
}

/** True when the condition tree carries the rental scope condition for `orgId` and the resolved scope. */
function hasScope(condition: unknown, orgId: string, scope: unknown): boolean {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return false;
  if (c.type === "and") return (c.conditions ?? []).some((sub) => hasScope(sub, orgId, scope));
  return c.type === "scope" && c.orgId === orgId && c.scope === scope;
}

function form(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("bike_id", overrides.bike_id ?? "BK-1");
  fd.set("type_id", overrides.type_id ?? "11111111-1111-4111-8111-111111111111");
  if (overrides.notes !== undefined) fd.set("notes", overrides.notes);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.state.rentalFindFirst.mockReset();
  h.mockRequireAdminContext.mockReset();
  h.mockResolveScope.mockReset();
  h.mockResolveScope.mockResolvedValue(EVENT_SCOPE);
  h.state.returningQueue.length = 0;
  h.state.updateWheres.length = 0;
  h.state.updateSets.length = 0;
  h.state.rentalWheres.length = 0;
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.mockUpdateSet.mockReturnValue({ where: h.mockUpdateWhere });
  h.mockUpdateWhere.mockResolvedValue(undefined);
});

describe("checkoutBike", () => {
  it("pins the reserved→checked_out transition and scopes every query to the org", async () => {
    h.state.rentalFindFirst.mockResolvedValue({ memberId: "m-1", status: "reserved" });
    h.state.returningQueue.push([{ id: "inv-1" }], [{ id: "r-1" }]);

    const result = await checkoutBike(TOKEN, "r-1", "inv-1");

    expect(result.success).toBe(true);
    // Pre-read is scoped by id + org.
    expect(hasEq(h.state.rentalWheres[0], "bikeRentals.id", "r-1")).toBe(true);
    expect(hasEq(h.state.rentalWheres[0], "bikeRentals.orgId", "org-1")).toBe(true);
    // Inventory guard: id + org + available; rental guard: id + org + reserved.
    expect(hasEq(h.state.updateWheres[0], "bikeInventory.id", "inv-1")).toBe(true);
    expect(hasEq(h.state.updateWheres[0], "bikeInventory.orgId", "org-1")).toBe(true);
    expect(hasEq(h.state.updateWheres[0], "bikeInventory.status", "available")).toBe(true);
    expect(hasEq(h.state.updateWheres[1], "bikeRentals.id", "r-1")).toBe(true);
    expect(hasEq(h.state.updateWheres[1], "bikeRentals.orgId", "org-1")).toBe(true);
    expect(hasEq(h.state.updateWheres[1], "bikeRentals.status", "reserved")).toBe(true);
    expect(h.state.updateSets[0]).toEqual(expect.objectContaining({ status: "rented", currentRenterId: "m-1" }));
    expect(h.state.updateSets[1]).toEqual(expect.objectContaining({ status: "checked_out", checkedOutBy: "admin-1" }));
    expect(h.mockAdminBikes).toHaveBeenCalledOnce();
  });

  it("rejects a rental that is not reserved with CONFLICT", async () => {
    h.state.rentalFindFirst.mockResolvedValue({ memberId: "m-1", status: "checked_out" });

    const result = await checkoutBike(TOKEN, "r-1", "inv-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("CONFLICT");
  });

  it("rejects a rental outside the org with NOT_FOUND", async () => {
    h.state.rentalFindFirst.mockResolvedValue(undefined);

    const result = await checkoutBike(TOKEN, "foreign", "inv-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
  });

  it("rejects when the bike is not available (first stock guard)", async () => {
    h.state.rentalFindFirst.mockResolvedValue({ memberId: "m-1", status: "reserved" });
    h.state.returningQueue.push([]); // inventory update matched nothing

    const result = await checkoutBike(TOKEN, "r-1", "inv-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("CONFLICT");
  });

  it("rejects when the rental is no longer reserved (second stock guard)", async () => {
    h.state.rentalFindFirst.mockResolvedValue({ memberId: "m-1", status: "reserved" });
    h.state.returningQueue.push([{ id: "inv-1" }], []); // rental update matched nothing (cancel raced)

    const result = await checkoutBike(TOKEN, "r-1", "inv-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("CONFLICT");
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await checkoutBike(TOKEN, "r-1", "inv-1");
    expect(result.success).toBe(false);
    expect(h.mockResolveScope).not.toHaveBeenCalled();
    expect(h.mockTransaction).not.toHaveBeenCalled();
  });

  it("resolves the rendered token with default write access and scopes the lookup and the rental update", async () => {
    h.state.rentalFindFirst.mockResolvedValue({ memberId: "m-1", status: "reserved" });
    h.state.returningQueue.push([{ id: "inv-1" }], [{ id: "r-1" }]);

    const result = await checkoutBike(TOKEN, "r-1", "inv-1");

    expect(result.success).toBe(true);
    // Exactly three arguments: no options object, so an archived event is refused.
    expect(h.mockResolveScope.mock.calls[0]).toEqual([
      { orgId: "org-1", profileId: "admin-1", role: "admin" },
      TOKEN,
      "manage",
    ]);
    expect(hasScope(h.state.rentalWheres[0], "org-1", EVENT_SCOPE)).toBe(true);
    expect(hasScope(h.state.updateWheres[1], "org-1", EVENT_SCOPE)).toBe(true);
    // Inventory is org-level stock: its guard carries no rental scope.
    expect(hasScope(h.state.updateWheres[0], "org-1", EVENT_SCOPE)).toBe(false);
  });

  it("scopes a delegate who passed the admin gate as an organizer of their own org", async () => {
    h.mockRequireAdminContext.mockResolvedValueOnce({ orgId: "org-1", profileId: "delegate-1", role: "member" });
    h.state.rentalFindFirst.mockResolvedValue({ memberId: "m-1", status: "reserved" });
    h.state.returningQueue.push([{ id: "inv-1" }], [{ id: "r-1" }]);

    await checkoutBike(TOKEN, "r-1", "inv-1");

    expect(h.mockResolveScope.mock.calls[0]?.[0]).toEqual({ orgId: "org-1", profileId: "delegate-1", role: "admin" });
  });

  it("returns NOT_FOUND with no write when the rental is outside the rendered scope", async () => {
    h.state.rentalFindFirst.mockResolvedValue(undefined);

    const result = await checkoutBike(TOKEN, "rental-of-event-b", "inv-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(hasScope(h.state.rentalWheres[0], "org-1", EVENT_SCOPE)).toBe(true);
    expect(h.state.updateSets).toHaveLength(0);
    expect(h.mockAdminBikes).not.toHaveBeenCalled();
  });

  it("refuses an archived event with EVENT_READ_ONLY before any read or write", async () => {
    h.mockResolveScope.mockRejectedValue(new EventReadOnlyError());

    const result = await checkoutBike(TOKEN, "r-1", "inv-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("EVENT_READ_ONLY");
    expect(h.mockResolveScope.mock.calls[0]).toHaveLength(3);
    expect(h.mockTransaction).not.toHaveBeenCalled();
    expect(h.state.updateSets).toHaveLength(0);
  });

  it("refuses a token that no longer resolves to an accessible scope", async () => {
    h.mockResolveScope.mockRejectedValue(new ForbiddenError("Event is not available"));

    const result = await checkoutBike("event-gone", "r-1", "inv-1");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("FORBIDDEN");
    expect(h.mockTransaction).not.toHaveBeenCalled();
  });
});

describe("returnBike", () => {
  it("pins the rented→available transition and scopes every query to the org", async () => {
    h.state.rentalFindFirst.mockResolvedValue({ bikeId: "inv-1", status: "checked_out" });
    h.state.returningQueue.push([{ id: "inv-1" }], [{ id: "r-1" }]);

    const result = await returnBike(TOKEN, "r-1", "refunded", "scratched");

    expect(result.success).toBe(true);
    expect(hasEq(h.state.rentalWheres[0], "bikeRentals.id", "r-1")).toBe(true);
    expect(hasEq(h.state.rentalWheres[0], "bikeRentals.orgId", "org-1")).toBe(true);
    expect(hasEq(h.state.updateWheres[0], "bikeInventory.id", "inv-1")).toBe(true);
    expect(hasEq(h.state.updateWheres[0], "bikeInventory.orgId", "org-1")).toBe(true);
    expect(hasEq(h.state.updateWheres[0], "bikeInventory.status", "rented")).toBe(true);
    expect(hasEq(h.state.updateWheres[1], "bikeRentals.id", "r-1")).toBe(true);
    expect(hasEq(h.state.updateWheres[1], "bikeRentals.orgId", "org-1")).toBe(true);
    expect(h.state.updateSets[1]).toEqual(expect.objectContaining({ status: "returned", depositStatus: "refunded" }));
  });

  it("rejects a rental that is not checked out", async () => {
    h.state.rentalFindFirst.mockResolvedValue({ bikeId: "inv-1", status: "reserved" });

    const result = await returnBike(TOKEN, "r-1", "refunded");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("CONFLICT");
  });

  it("rejects when the bike is not in rented state (stock guard)", async () => {
    h.state.rentalFindFirst.mockResolvedValue({ bikeId: "inv-1", status: "checked_out" });
    h.state.returningQueue.push([]); // inventory update matched nothing

    const result = await returnBike(TOKEN, "r-1", "refunded");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("CONFLICT");
  });

  it("resolves the token with read access (reconciliation) and scopes the lookup and the rental update", async () => {
    h.state.rentalFindFirst.mockResolvedValue({ bikeId: "inv-1", status: "checked_out" });
    h.state.returningQueue.push([{ id: "inv-1" }]);

    const result = await returnBike(TOKEN, "r-1", "forfeited");

    expect(result.success).toBe(true);
    expect(h.mockResolveScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "admin-1", role: "admin" },
      TOKEN,
      "manage",
      { access: "read" },
    );
    expect(hasScope(h.state.rentalWheres[0], "org-1", EVENT_SCOPE)).toBe(true);
    expect(hasScope(h.state.updateWheres[1], "org-1", EVENT_SCOPE)).toBe(true);
    expect(hasScope(h.state.updateWheres[0], "org-1", EVENT_SCOPE)).toBe(false);
  });

  it("returns NOT_FOUND with no write when the rental is outside the rendered scope", async () => {
    h.state.rentalFindFirst.mockResolvedValue(undefined);

    const result = await returnBike(TOKEN, "rental-of-event-b", "refunded");

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("NOT_FOUND");
    expect(h.state.updateSets).toHaveLength(0);
    expect(h.mockAdminBikes).not.toHaveBeenCalled();
  });

  it("is admin-gated before resolving the scope", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());

    const result = await returnBike(TOKEN, "r-1", "refunded");

    expect(result.success).toBe(false);
    expect(h.mockResolveScope).not.toHaveBeenCalled();
    expect(h.mockTransaction).not.toHaveBeenCalled();
  });
});

describe("addBikeToInventory", () => {
  it("validates and stamps orgId from the session", async () => {
    const result = await addBikeToInventory(form({ notes: "blue" }));

    expect(result.success).toBe(true);
    expect(h.state.insertValues).toHaveBeenCalledWith({
      bikeId: "BK-1",
      typeId: "11111111-1111-4111-8111-111111111111",
      notes: "blue",
      orgId: "org-1",
    });
  });

  it("rejects a missing bike id with VALIDATION", async () => {
    const result = await addBikeToInventory(form({ bike_id: "" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(h.state.insertValues).not.toHaveBeenCalled();
  });

  it("rejects a non-uuid type id with VALIDATION", async () => {
    const result = await addBikeToInventory(form({ type_id: "not-a-uuid" }));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
  });
});

describe("updateBikeStatus", () => {
  it("scopes the update to the bike id AND the session org", async () => {
    const result = await updateBikeStatus("inv-1", "maintenance", "flat tyre");

    expect(result.success).toBe(true);
    expect(h.mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: "maintenance", notes: "flat tyre" }),
    );
    expect(hasEq(h.mockUpdateWhere.mock.calls[0][0], "bikeInventory.orgId", "org-1")).toBe(true);
  });

  it("rejects an unknown status with VALIDATION", async () => {
    const result = await updateBikeStatus("inv-1", "exploded");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
  });
});
