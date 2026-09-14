import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A scholarship is only a label; the discount code attached to it is what actually reduces
 * what a member pays at checkout. Every action here has to keep those two in step, and each
 * one fails the same silent way when it does not — a live promo code with nothing behind it,
 * redeemable by anyone who knows the string, while the admin UI reads exactly as intended.
 *
 * That is why this file concentrates on the compensation and side-effect paths rather than
 * the happy path: they are pure error-path code, they never run in manual testing, and their
 * failure mode is money rather than an exception.
 *
 * `actions.test.ts` in this directory already covers markScholarshipUsed's payment gate; this
 * file is named for its concern instead of replacing it, matching how the applications
 * directory splits its action tests.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    discountCodeRows: [{ id: "code-1" }] as unknown[],
    scholarshipRows: [{ id: "sch-1", promoCode: "SCHOLAR24" }] as unknown[],
    insertedInto: [] as { table: string; values: unknown }[],
    deletes: [] as { table: string; condition: unknown }[],
    updates: [] as { values: unknown; condition: unknown }[],
    /** Every `where` handed to scholarships.findFirst, so the lookup's scoping is asserted. */
    lookups: [] as unknown[],
    existingScholarship: null as unknown,
    updatedScholarship: null as unknown,
    /** Set to throw from the matching insert, to drive the compensation branches. */
    failDiscountInsert: null as unknown,
    failScholarshipInsert: null as unknown,
  };
  return {
    state,
    mockRequireAdminContext: vi.fn(),
    mockHasAdminRole: vi.fn(),
    mockGetActiveYear: vi.fn(),
    mockSyncToGivebutter: vi.fn(),
    mockDeactivateDiscountCode: vi.fn(),
    mockReactivateDiscountCode: vi.fn(),
    mockSyncDiscountCodeUsage: vi.fn(),
    mockTrack: vi.fn(),
    mockInvalidateScholarships: vi.fn(),
    mockInvalidateDiscounts: vi.fn(),
    mockIsUniqueViolation: vi.fn(),
  };
});

/** Any table/column resolves to a sentinel, so the schema list never needs maintaining. */
const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            {},
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${col}`) },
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
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: (table: { __table?: string }) => ({
      values: (values: unknown) => {
        const name = table?.__table ?? "unknown";
        h.state.insertedInto.push({ table: name, values });
        const fail = name === "discountCodes" ? h.state.failDiscountInsert : h.state.failScholarshipInsert;
        const rows = name === "discountCodes" ? h.state.discountCodeRows : h.state.scholarshipRows;
        return {
          returning: async () => {
            if (fail) throw fail;
            return rows;
          },
        };
      },
    }),
    delete: (table: { __table?: string }) => ({
      where: async (condition: unknown) => {
        h.state.deletes.push({ table: table?.__table ?? "unknown", condition });
      },
    }),
    update: () => ({
      set: (values: unknown) => ({
        where: (condition: unknown) => ({
          returning: async () => {
            h.state.updates.push({ values, condition });
            return h.state.updatedScholarship ? [h.state.updatedScholarship] : [];
          },
        }),
      }),
    }),
    query: {
      scholarships: {
        findFirst: async (args: { where?: unknown }) => {
          h.state.lookups.push(args?.where);
          return h.state.existingScholarship;
        },
      },
    },
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.mockHasAdminRole }));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: h.mockGetActiveYear }));

vi.mock("@playa-os/portal-data/services/scholarship-sync", () => ({
  syncScholarshipCodeToGivebutter: h.mockSyncToGivebutter,
  deactivateDiscountCode: h.mockDeactivateDiscountCode,
  reactivateDiscountCode: h.mockReactivateDiscountCode,
  reconcileScholarshipCodes: vi.fn(),
  syncDiscountCodeUsage: h.mockSyncDiscountCodeUsage,
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { SCHOLARSHIP_CREATED: "scholarship_created", SCHOLARSHIP_STATUS_UPDATED: "scholarship_status_updated" },
  track: h.mockTrack,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminScholarships: h.mockInvalidateScholarships, settingsDiscounts: h.mockInvalidateDiscounts },
}));

vi.mock("@playa-os/portal-infra/db/errors", () => ({ isUniqueViolation: h.mockIsUniqueViolation }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { createScholarship, deleteScholarship, reactivateScholarship, updateScholarshipStatus } from "./actions";

function boundValues(condition: unknown, out: unknown[] = []): unknown[] {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return out;
  if (c.type === "and") for (const sub of c.conditions ?? []) boundValues(sub, out);
  else if (c.type === "eq") out.push(c.right);
  return out;
}

const INPUT = { userId: "member-1", promoCode: "scholar24", discountAmount: 250 };

beforeEach(() => {
  vi.clearAllMocks();
  h.state.insertedInto.length = 0;
  h.state.deletes.length = 0;
  h.state.failDiscountInsert = null;
  h.state.failScholarshipInsert = null;
  h.state.updates.length = 0;
  h.state.lookups.length = 0;
  h.state.existingScholarship = null;
  h.state.updatedScholarship = { id: "sch-1", status: "used" };
  h.state.discountCodeRows = [{ id: "code-1" }];
  h.state.scholarshipRows = [{ id: "sch-1", promoCode: "SCHOLAR24" }];
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "admin-1", role: "admin" });
  h.mockHasAdminRole.mockResolvedValue(true);
  h.mockGetActiveYear.mockResolvedValue({ year: 2026 });
  h.mockSyncToGivebutter.mockResolvedValue(undefined);
  h.mockDeactivateDiscountCode.mockResolvedValue(undefined);
  h.mockReactivateDiscountCode.mockResolvedValue(undefined);
  h.mockSyncDiscountCodeUsage.mockResolvedValue(undefined);
  h.mockTrack.mockResolvedValue(undefined);
  h.mockIsUniqueViolation.mockReturnValue(false);
});

describe("createScholarship", () => {
  describe("gating", () => {
    it("refuses an admin without the finance sub-role", async () => {
      // The page-level check only gates the UI; invoking the action directly would otherwise
      // mint a discount code with no finance authority behind it.
      h.mockHasAdminRole.mockResolvedValue(false);

      const result = await createScholarship(INPUT);

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toMatch(/finance/i);
      expect(h.state.insertedInto).toHaveLength(0);
    });

    it("refuses when the org has no active camp year", async () => {
      h.mockGetActiveYear.mockResolvedValue(null);

      const result = await createScholarship(INPUT);

      expect(result.success).toBe(false);
      expect(h.state.insertedInto).toHaveLength(0);
    });

    it("prefers an explicit year over the org's active year", async () => {
      await createScholarship({ ...INPUT, year: 2025 });

      const code = h.state.insertedInto.find((i) => i.table === "discountCodes");
      expect((code?.values as { year?: number })?.year).toBe(2025);
      expect(h.mockGetActiveYear).not.toHaveBeenCalled();
    });
  });

  describe("the happy path", () => {
    it("normalises the promo code to upper case on both rows", async () => {
      // The code is what a member types at checkout; casing must not decide whether it matches.
      await createScholarship(INPUT);

      const code = h.state.insertedInto.find((i) => i.table === "discountCodes");
      const scholarship = h.state.insertedInto.find((i) => i.table === "scholarships");
      expect((code?.values as { code?: string })?.code).toBe("SCHOLAR24");
      expect((scholarship?.values as { promoCode?: string })?.promoCode).toBe("SCHOLAR24");
    });

    it("writes both rows scoped to the org and returns the scholarship", async () => {
      const result = await createScholarship(INPUT);

      expect(result.success).toBe(true);
      if (result.success) expect(result.data).toMatchObject({ id: "sch-1" });
      for (const row of h.state.insertedInto) {
        expect((row.values as { orgId?: string }).orgId, `${row.table} must carry the org`).toBe("org-1");
      }
      expect(h.state.deletes).toHaveLength(0);
    });

    it("caps the code at a single use", async () => {
      await createScholarship(INPUT);

      const code = h.state.insertedInto.find((i) => i.table === "discountCodes");
      expect((code?.values as { maxUses?: number })?.maxUses).toBe(1);
    });

    it("reports the award to analytics with the normalised code", async () => {
      await createScholarship(INPUT);

      expect(h.mockTrack).toHaveBeenCalledWith("member-1", "scholarship_created", {
        promoCode: "SCHOLAR24",
        discountAmount: 250,
      });
    });

    it("returns successfully even though the analytics call rejects", async () => {
      // Note the limit of this one: track() is fire-and-forget, so the action returns
      // successfully whether or not its rejection is caught. The `.catch(() => undefined)`
      // on that call exists to keep the rejection off the process, and that is not
      // observable from inside a vitest worker — so it is not asserted here rather than
      // asserted vacuously.
      h.mockTrack.mockRejectedValue(new Error("segment down"));

      const result = await createScholarship(INPUT);

      expect(result.success).toBe(true);
    });
  });

  describe("compensation", () => {
    it("reports a duplicate promo code as a conflict, naming the code", async () => {
      h.state.failDiscountInsert = new Error("duplicate key");
      h.mockIsUniqueViolation.mockReturnValue(true);

      const result = await createScholarship(INPUT);

      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain('"SCHOLAR24" already exists');
    });

    it("deletes the local code when the Givebutter sync fails", async () => {
      h.mockSyncToGivebutter.mockRejectedValue(new Error("givebutter 500"));

      const result = await createScholarship(INPUT);

      // Left behind, the code still applies at dues checkout for a scholarship that was
      // never created — a discount nobody was awarded.
      expect(h.state.deletes).toHaveLength(1);
      expect(boundValues(h.state.deletes[0]?.condition)).toEqual(expect.arrayContaining(["code-1", "org-1"]));
      expect(result.success).toBe(false);
      // Actionable guidance, not the generic "Something went wrong".
      if (!result.success) expect(result.error).toMatch(/Givebutter integration/i);
      expect(h.state.insertedInto.some((i) => i.table === "scholarships")).toBe(false);
    });

    it("deactivates and deletes the code when the scholarship insert fails", async () => {
      h.state.failScholarshipInsert = new Error("constraint violation");

      const result = await createScholarship(INPUT);

      // Givebutter already has the code by this point, so a local delete alone is not enough.
      expect(h.mockDeactivateDiscountCode).toHaveBeenCalledWith("code-1", "org-1");
      expect(boundValues(h.state.deletes[0]?.condition)).toEqual(expect.arrayContaining(["code-1", "org-1"]));
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("constraint violation");
    });

    it("still deletes the local code when the Givebutter deactivate also fails", async () => {
      h.state.failScholarshipInsert = new Error("constraint violation");
      h.mockDeactivateDiscountCode.mockRejectedValue(new Error("givebutter unreachable"));

      const result = await createScholarship(INPUT);

      // The deactivate is best-effort; its failure must not strand the local row too.
      expect(h.state.deletes).toHaveLength(1);
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("constraint violation");
    });
  });
});

/**
 * A scholarship's status and its discount code have to move together. The code is what
 * actually applies the discount at checkout, so the status is only a label — expiring a
 * scholarship without deactivating its code leaves the discount fully redeemable, and the
 * admin sees "expired" in the UI either way. That divergence is invisible until someone
 * uses the code.
 */
describe("updateScholarshipStatus", () => {
  beforeEach(() => {
    h.state.existingScholarship = {
      id: "sch-1",
      userId: "member-1",
      year: 2026,
      discountCodeId: "code-1",
      status: "assigned",
    };
  });

  it("refuses an admin without the finance sub-role", async () => {
    h.mockHasAdminRole.mockResolvedValue(false);

    const result = await updateScholarshipStatus("sch-1", "used");

    expect(result.success).toBe(false);
    expect(h.state.updates).toHaveLength(0);
  });

  it("rejects a scholarship that does not belong to the org", async () => {
    h.state.existingScholarship = null;

    const result = await updateScholarshipStatus("sch-from-another-camp", "used");

    expect(result.success).toBe(false);
    expect(h.state.updates).toHaveLength(0);
    // The lookup itself must be org-scoped. Returning null only simulates the miss —
    // without this, dropping orgId from the findFirst would still pass.
    expect(boundValues(h.state.lookups[0])).toEqual(expect.arrayContaining(["sch-from-another-camp", "org-1"]));
  });

  it("refuses a transition out of a terminal status", async () => {
    // "used" is terminal, so re-using an already-used scholarship must not re-run the
    // discount-code sync.
    h.state.existingScholarship = { ...(h.state.existingScholarship as object), status: "used" };

    const result = await updateScholarshipStatus("sch-1", "used");

    expect(result.success).toBe(false);
    expect(h.state.updates).toHaveLength(0);
    expect(h.mockSyncDiscountCodeUsage).not.toHaveBeenCalled();
  });

  it("scopes the update to the org", async () => {
    await updateScholarshipStatus("sch-1", "used");

    // Unscoped, this writes a status onto another camp's scholarship.
    const bound = boundValues(h.state.updates[0]?.condition);
    expect(bound).toEqual(expect.arrayContaining(["sch-1", "org-1"]));
  });

  it("syncs the code's usage when the scholarship is marked used", async () => {
    await updateScholarshipStatus("sch-1", "used");

    expect(h.mockSyncDiscountCodeUsage).toHaveBeenCalledWith("code-1", "member-1", 2026, "org-1");
    expect(h.mockDeactivateDiscountCode).not.toHaveBeenCalled();
  });

  it("syncs discount usage before updating the scholarship status", async () => {
    let syncedFirst = false;
    h.mockSyncDiscountCodeUsage.mockImplementation(async () => {
      syncedFirst = h.state.updates.length === 0;
    });

    await updateScholarshipStatus("sch-1", "used");

    expect(h.mockSyncDiscountCodeUsage).toHaveBeenCalledWith("code-1", "member-1", 2026, "org-1");
    expect(syncedFirst, "usage must sync before the status is updated").toBe(true);
    expect(h.state.updates).toHaveLength(1);
  });

  it("keeps the scholarship status when usage sync fails", async () => {
    h.mockSyncDiscountCodeUsage.mockRejectedValue(new Error("givebutter unreachable"));

    const result = await updateScholarshipStatus("sch-1", "used");

    expect(result.success).toBe(false);
    expect(h.state.updates).toHaveLength(0);
  });

  it("deactivates the code when the scholarship expires", async () => {
    await updateScholarshipStatus("sch-1", "expired");

    // Without this, an expired scholarship's promo code still applies at checkout.
    expect(h.mockDeactivateDiscountCode).toHaveBeenCalledWith("code-1", "org-1");
    expect(h.mockSyncDiscountCodeUsage).not.toHaveBeenCalled();
  });

  it("deactivates the discount code before updating the scholarship status", async () => {
    let deactivatedFirst = false;
    h.mockDeactivateDiscountCode.mockImplementation(async () => {
      deactivatedFirst = h.state.updates.length === 0;
    });

    await updateScholarshipStatus("sch-1", "expired");

    expect(h.mockDeactivateDiscountCode).toHaveBeenCalledWith("code-1", "org-1");
    expect(deactivatedFirst, "the code must be deactivated before the status is updated").toBe(true);
    // The ordering assertion above must not pass vacuously if the DB write is
    // skipped entirely — the status update has to actually land.
    expect(h.state.updates).toHaveLength(1);
  });

  it("keeps the scholarship status when the code cannot be deactivated", async () => {
    h.mockDeactivateDiscountCode.mockRejectedValue(new Error("givebutter unreachable"));

    const result = await updateScholarshipStatus("sch-1", "expired");

    expect(result.success).toBe(false);
    expect(h.state.updates).toHaveLength(0);
  });

  it("stamps usedAt only when marking used", async () => {
    await updateScholarshipStatus("sch-1", "used");
    expect((h.state.updates[0]?.values as { usedAt?: string | null })?.usedAt).toEqual(expect.any(String));

    h.state.updates.length = 0;
    await updateScholarshipStatus("sch-1", "expired");
    expect((h.state.updates[0]?.values as { usedAt?: string | null })?.usedAt).toBeNull();
  });

  it("skips the code side-effects for a scholarship with no discount code", async () => {
    h.state.existingScholarship = { ...(h.state.existingScholarship as object), discountCodeId: null };

    const result = await updateScholarshipStatus("sch-1", "expired");

    expect(result.success).toBe(true);
    expect(h.mockDeactivateDiscountCode).not.toHaveBeenCalled();
  });

  it("reactivates the discount code only after the status write when re-assigning", async () => {
    h.state.existingScholarship = {
      ...(h.state.existingScholarship as object),
      status: "expired",
    };
    h.state.updatedScholarship = { id: "sch-1", status: "assigned" };

    let reactivatedAfterWrite = false;
    h.mockReactivateDiscountCode.mockImplementation(async () => {
      reactivatedAfterWrite = h.state.updates.length > 0;
    });

    await updateScholarshipStatus("sch-1", "assigned");

    expect(h.mockReactivateDiscountCode).toHaveBeenCalledWith("code-1", "org-1");
    expect(reactivatedAfterWrite, "reactivation must run after the DB write lands").toBe(true);
    expect(h.state.updates).toHaveLength(1);
    expect(h.mockDeactivateDiscountCode).not.toHaveBeenCalled();
    expect(h.mockSyncDiscountCodeUsage).not.toHaveBeenCalled();
  });

  it("does not reactivate when marking used or expired", async () => {
    await updateScholarshipStatus("sch-1", "used");
    expect(h.mockReactivateDiscountCode).not.toHaveBeenCalled();

    h.state.updates.length = 0;
    h.mockReactivateDiscountCode.mockClear();
    await updateScholarshipStatus("sch-1", "expired");
    expect(h.mockReactivateDiscountCode).not.toHaveBeenCalled();
  });
});

describe("reactivateScholarship", () => {
  beforeEach(() => {
    h.state.existingScholarship = {
      id: "sch-1",
      userId: "member-1",
      year: 2026,
      discountCodeId: "code-1",
      status: "expired",
    };
    h.state.updatedScholarship = { id: "sch-1", status: "assigned" };
  });

  it("moves an expired scholarship back to assigned and turns its code on", async () => {
    await reactivateScholarship("sch-1");

    expect((h.state.updates[0]?.values as { status?: string })?.status).toBe("assigned");
    expect(h.mockReactivateDiscountCode).toHaveBeenCalledWith("code-1", "org-1");
  });

  it("refuses to reactivate a used scholarship", async () => {
    h.state.existingScholarship = { ...(h.state.existingScholarship as object), status: "used" };

    await reactivateScholarship("sch-1");

    expect(h.state.updates).toHaveLength(0);
    expect(h.mockReactivateDiscountCode).not.toHaveBeenCalled();
  });
});

describe("deleteScholarship", () => {
  beforeEach(() => {
    h.state.existingScholarship = { id: "sch-1", discountCodeId: "code-1" };
  });

  it("refuses an admin without the finance sub-role", async () => {
    h.mockHasAdminRole.mockResolvedValue(false);

    const result = await deleteScholarship("sch-1");

    expect(result.success).toBe(false);
    expect(h.state.deletes).toHaveLength(0);
  });

  it("rejects a scholarship that does not belong to the org", async () => {
    h.state.existingScholarship = null;

    const result = await deleteScholarship("sch-from-another-camp");

    expect(result.success).toBe(false);
    // An unscoped delete here is unrecoverable, so nothing may be issued on a miss.
    expect(h.state.deletes).toHaveLength(0);
    expect(boundValues(h.state.lookups[0])).toEqual(expect.arrayContaining(["sch-from-another-camp", "org-1"]));
  });

  it("scopes the delete to the org", async () => {
    const result = await deleteScholarship("sch-1");

    expect(result.success).toBe(true);
    const del = h.state.deletes.find((d) => d.table === "scholarships");
    expect(boundValues(del?.condition)).toEqual(expect.arrayContaining(["sch-1", "org-1"]));
  });

  it("deactivates the discount code before deleting the row", async () => {
    let deactivatedFirst = false;
    h.mockDeactivateDiscountCode.mockImplementation(async () => {
      deactivatedFirst = h.state.deletes.length === 0;
    });

    await deleteScholarship("sch-1");

    expect(h.mockDeactivateDiscountCode).toHaveBeenCalledWith("code-1", "org-1");
    // Order is the whole point. Deleting first and then failing to deactivate strands a
    // live promo code with nothing behind it, and the UI reports a clean delete.
    expect(deactivatedFirst, "the code must be deactivated before the row is deleted").toBe(true);
  });

  it("keeps the scholarship when the code cannot be deactivated", async () => {
    h.mockDeactivateDiscountCode.mockRejectedValue(new Error("givebutter unreachable"));

    const result = await deleteScholarship("sch-1");

    // Recoverable and visible: the scholarship is still listed and the admin can retry.
    // The reverse failure — row gone, code live — is neither.
    expect(result.success).toBe(false);
    expect(h.state.deletes).toHaveLength(0);
  });

  it("deletes cleanly when there is no discount code to deactivate", async () => {
    h.state.existingScholarship = { id: "sch-1", discountCodeId: null };

    const result = await deleteScholarship("sch-1");

    expect(result.success).toBe(true);
    expect(h.mockDeactivateDiscountCode).not.toHaveBeenCalled();
  });
});
