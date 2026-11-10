import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminContext,
  mockHasAdminRole,
  mockHasSucceededPayment,
  mockRedirect,
  mockFindFirst,
  mockUpdateStatus,
} = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockHasSucceededPayment: vi.fn(),
  mockRedirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
  mockFindFirst: vi.fn(),
  mockUpdateStatus: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mockRedirect }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));
vi.mock("@playa-os/portal-data/payments/succeeded-payments", () => ({
  hasSucceededPayment: mockHasSucceededPayment,
  NO_SUCCEEDED_PAYMENT_MESSAGE: "no-succeeded-payment",
  PAYMENT_LOOKUP_DEGRADED_MESSAGE: "lookup-degraded",
}));
vi.mock("@playa-os/db/schema", () => ({ discountCodes: {}, scholarships: {} }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { scholarships: { findFirst: mockFindFirst } } },
}));
vi.mock("@playa-os/portal-data/scholarships/write", () => ({
  createScholarship: vi.fn(),
  updateScholarshipStatus: mockUpdateStatus,
  deleteScholarship: vi.fn(),
}));
vi.mock("@playa-os/portal-data/analytics", () => ({ EVENTS: {}, track: vi.fn(() => Promise.resolve()) }));
// The archived-event check (ADR-132) is covered in scholarship-lifecycle-actions.test.ts.
vi.mock("@/lib/row-event-writable", () => ({ assertScholarshipWritable: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: vi.fn() }));
vi.mock("./page-data", () => ({ scholarshipsInScope: vi.fn() }));
vi.mock("@playa-os/portal-data/services/scholarship-sync", () => ({
  deactivateDiscountCode: vi.fn(),
  reactivateDiscountCode: vi.fn(),
  syncDiscountCodeUsage: vi.fn(),
  syncScholarshipCodeToGivebutter: vi.fn(),
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminScholarships: vi.fn(), settingsDiscounts: vi.fn() },
}));
vi.mock("@playa-os/portal-infra/db/errors", async (importOriginal) => ({
  // Partial: the error boundary also reads isLockConflict from this module.
  ...(await importOriginal<typeof import("@playa-os/portal-infra/db/errors")>()),
  isUniqueViolation: vi.fn(),
}));
vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  ConflictError: class extends Error {},
  ForbiddenError: class extends Error {},
  NotFoundError: class extends Error {},
}));
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error };
    }
  },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { markScholarshipUsed } from "./actions";

describe("markScholarshipUsed payment gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockHasAdminRole.mockResolvedValue(true);
    mockFindFirst.mockResolvedValue({
      id: "sch-1",
      userId: "user-1",
      year: 2026,
      discountCodeId: null,
      status: "assigned",
    });
    mockUpdateStatus.mockResolvedValue({ ok: true, value: { id: "sch-1", status: "used", userId: "user-1" } });
  });

  it("redirects with the degraded message when the payment lookup fails", async () => {
    mockHasSucceededPayment.mockRejectedValueOnce(new Error("rls denied"));

    await expect(markScholarshipUsed("sch-1")).rejects.toThrow("REDIRECT:/admin/scholarships?error=lookup-degraded");
    expect(mockUpdateStatus).not.toHaveBeenCalled();
  });

  it("redirects with the no-payment message when the member has no succeeded payment", async () => {
    mockHasSucceededPayment.mockResolvedValueOnce(false);

    await expect(markScholarshipUsed("sch-1")).rejects.toThrow(
      "REDIRECT:/admin/scholarships?error=no-succeeded-payment",
    );
    expect(mockUpdateStatus).not.toHaveBeenCalled();
  });

  it("proceeds to the status update when the member has a succeeded payment", async () => {
    mockHasSucceededPayment.mockResolvedValueOnce(true);

    await markScholarshipUsed("sch-1");

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockHasSucceededPayment).toHaveBeenCalledWith(expect.anything(), "user-1", "org-1");
    expect(mockUpdateStatus).toHaveBeenCalled();
  });

  it("does not look up payment or update when the scholarship is missing", async () => {
    mockFindFirst.mockResolvedValueOnce(undefined);

    await markScholarshipUsed("sch-1");

    expect(mockHasSucceededPayment).not.toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockUpdateStatus).not.toHaveBeenCalled();
  });
});
