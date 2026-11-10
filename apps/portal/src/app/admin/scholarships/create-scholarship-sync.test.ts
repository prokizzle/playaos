import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The create form's event path still creates the Givebutter promo code (playa-0i3qp.11.2.19,
 * review thread on #2378). The action runs the real shared write, so this pins the whole path:
 * the rendered event scope reaches `syncScholarshipCodeToGivebutter` as `{ eventId }`, and an
 * annual scope as `{ year }`. Only the provider sync and the database are faked.
 */
const h = vi.hoisted(() => ({
  resolveScope: vi.fn(),
  syncToGivebutter: vi.fn(),
  inserted: [] as Array<{ table: unknown; values: unknown }>,
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: vi.fn().mockResolvedValue(true) }));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.resolveScope }));
vi.mock("./page-data", () => ({ scholarshipsInScope: vi.fn() }));
vi.mock("@playa-os/portal-data/analytics", () => ({ EVENTS: {}, track: vi.fn(() => Promise.resolve()) }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminScholarships: vi.fn(), settingsDiscounts: vi.fn() },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-data/services/scholarship-sync", () => ({
  syncScholarshipCodeToGivebutter: h.syncToGivebutter,
  deactivateDiscountCode: vi.fn(),
  reactivateDiscountCode: vi.fn(),
  syncReactivatedDiscountCode: vi.fn(),
  syncDiscountCodeUsage: vi.fn(),
  reconcileScholarshipCodes: vi.fn(),
}));
vi.mock("@playa-os/db/client", async () => {
  const { discountCodes } = await import("@playa-os/db/schema");
  const db = {
    query: {
      profiles: { findFirst: vi.fn().mockResolvedValue({ id: "u1" }) },
      events: {
        findFirst: vi.fn().mockResolvedValue({
          id: "00000000-0000-4000-8000-0000000000b1",
          status: "published",
          preset: null,
          featureOverrides: {},
        }),
      },
      organizations: { findFirst: vi.fn().mockResolvedValue({ preset: null, features: {} }) },
      eventParticipations: { findFirst: vi.fn().mockResolvedValue({ profileId: "u1" }) },
    },
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        h.inserted.push({ table, values });
        const row = table === discountCodes ? { id: "dc-1" } : { id: "s-1", promoCode: "CAMP50" };
        return { returning: () => Promise.resolve([row]) };
      },
    }),
    delete: () => ({ where: vi.fn().mockResolvedValue(undefined) }),
    // The in-transaction locks and the archived-event check (org, member, event rows).
    select: () => {
      const chain = {
        from: () => chain,
        where: () => chain,
        limit: () => chain,
        for: () => Promise.resolve([{ id: "row", status: "published" }]),
      };
      return chain;
    },
    transaction: async (cb: (tx: unknown) => Promise<unknown>) => cb(db),
  };
  return { dbAdmin: db };
});

const { createScholarship } = await import("./actions");

const INPUT = { userId: "u1", promoCode: "camp50", discountAmount: 50 };

describe("createScholarship provider sync scope", () => {
  beforeEach(() => {
    h.resolveScope.mockReset();
    h.syncToGivebutter.mockReset().mockResolvedValue({ synced: true });
    h.inserted = [];
  });

  it("syncs an event scholarship's code to Givebutter with the rendered event", async () => {
    h.resolveScope.mockResolvedValue({
      kind: "event",
      event: { id: "00000000-0000-4000-8000-0000000000b1" },
      year: 2030,
    });

    const result = await createScholarship("token", INPUT);

    expect(result).toMatchObject({ success: true });
    expect(h.syncToGivebutter).toHaveBeenCalledTimes(1);
    expect(h.syncToGivebutter).toHaveBeenCalledWith("dc-1", "org-1", {
      eventId: "00000000-0000-4000-8000-0000000000b1",
    });
  });

  it("syncs an annual scholarship's code with the scope's year", async () => {
    h.resolveScope.mockResolvedValue({ kind: "annual", year: 2030 });

    const result = await createScholarship("token", INPUT);

    expect(result).toMatchObject({ success: true });
    expect(h.syncToGivebutter).toHaveBeenCalledWith("dc-1", "org-1", { year: 2030 });
  });
});
