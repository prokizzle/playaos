import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Action-layer tests for the scholarship Server Actions. The Drizzle-level
 * compensation/ordering logic now lives in `@playa-os/portal-data/scholarships/write`
 * (covered by its own test); these tests assert the action's finance gate,
 * delegation, cache invalidation, analytics and error mapping, and that an archived event's
 * scholarship is refused before the shared write runs (ADR-132). The row lookup is stubbed here and
 * covered in lib/row-event-writable.test.ts.
 */

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockCreate: vi.fn(),
  mockUpdateStatus: vi.fn(),
  mockDelete: vi.fn(),
  mockAssertScholarshipWritable: vi.fn(),
  mockTrack: vi.fn(),
  mockResolveScope: vi.fn(),
  mockInvalidateScholarships: vi.fn(),
  mockInvalidateDiscounts: vi.fn(),
  mockRedirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: h.mockRedirect }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.mockHasAdminRole }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/db/schema", () => ({ scholarships: { id: "id", orgId: "orgId" }, discountCodes: {}, profiles: {} }));
vi.mock("@playa-os/portal-data/scholarships/write", () => ({
  createScholarship: h.mockCreate,
  updateScholarshipStatus: h.mockUpdateStatus,
  deleteScholarship: h.mockDelete,
}));
vi.mock("@/lib/row-event-writable", () => ({ assertScholarshipWritable: h.mockAssertScholarshipWritable }));
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { SCHOLARSHIP_CREATED: "created", SCHOLARSHIP_STATUS_UPDATED: "updated" },
  track: h.mockTrack,
}));
vi.mock("@playa-os/portal-data/payments/succeeded-payments", () => ({
  hasSucceededPayment: vi.fn().mockResolvedValue(true),
  NO_SUCCEEDED_PAYMENT_MESSAGE: "no-succeeded-payment",
  PAYMENT_LOOKUP_DEGRADED_MESSAGE: "lookup-degraded",
}));
// The page's scope token is re-authorized by the shared resolver (covered in request-event-scope tests).
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveScope }));
vi.mock("./page-data", () => ({ scholarshipsInScope: vi.fn() }));
vi.mock("@playa-os/portal-data/services/scholarship-sync", () => ({ reconcileScholarshipCodes: vi.fn() }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminScholarships: h.mockInvalidateScholarships, settingsDiscounts: h.mockInvalidateDiscounts },
}));
vi.mock("@playa-os/portal-infra/errors/errors", () => ({
  ConflictError: class ConflictError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  NotFoundError: class NotFoundError extends Error {},
  ValidationError: class ValidationError extends Error {},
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

const {
  createScholarship,
  createScholarshipFromForm,
  deleteScholarship,
  deleteScholarshipFromForm,
  markScholarshipExpired,
  reactivateScholarship,
  updateScholarshipStatus,
} = await import("./actions");
const Errors = await import("@playa-os/portal-infra/errors/errors");

beforeEach(() => {
  vi.clearAllMocks();
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.mockHasAdminRole.mockResolvedValue(true);
  h.mockTrack.mockReturnValue(Promise.resolve());
  h.mockResolveScope.mockReset().mockResolvedValue({ kind: "annual", year: 2027 });
  h.mockCreate.mockResolvedValue({ ok: true, value: { id: "sch-1", promoCode: "CAMP50", userId: "u1" } });
  h.mockUpdateStatus.mockResolvedValue({ ok: true, value: { id: "sch-1", status: "used", userId: "u1" } });
  h.mockDelete.mockResolvedValue({ ok: true, value: { id: "sch-1" } });
  h.mockAssertScholarshipWritable.mockReset();
  h.mockAssertScholarshipWritable.mockResolvedValue(undefined);
});

const TOKEN = "rendered-scope-token";

describe("createScholarship", () => {
  it("refuses an admin without the finance sub-role", async () => {
    h.mockHasAdminRole.mockResolvedValue(false);
    const result = await createScholarship(TOKEN, { userId: "u1", promoCode: "X", discountAmount: 10 });
    expect(result.success).toBe(false);
    expect(h.mockCreate).not.toHaveBeenCalled();
  });

  it("delegates to the shared write and invalidates + tracks", async () => {
    const result = await createScholarship(TOKEN, { userId: "u1", promoCode: "camp50", discountAmount: 50 });
    expect(result.success).toBe(true);
    expect(h.mockCreate).toHaveBeenCalledWith({
      db: expect.anything(),
      orgId: "org-1",
      scope: { kind: "annual", year: 2027 },
      data: { userId: "u1", promoCode: "camp50", discountAmount: 50 },
    });
    expect(h.mockInvalidateScholarships).toHaveBeenCalled();
    expect(h.mockTrack).toHaveBeenCalledWith("u1", "created", expect.objectContaining({ promoCode: "CAMP50" }));
  });

  it("re-authorizes the rendered scope token for a write, never the active year (playa-0i3qp.11.2.19)", async () => {
    await createScholarship(TOKEN, { userId: "u1", promoCode: "X", discountAmount: 10 });
    expect(h.mockResolveScope).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), TOKEN, "manage");
  });

  it.each(["burn", "regional"])("writes event_id for same-year event %s from its token", async (eventId) => {
    h.mockResolveScope.mockResolvedValue({ kind: "event", event: { id: eventId }, year: 2027 });
    await createScholarship(TOKEN, { userId: "u1", promoCode: "X", discountAmount: 10 });
    expect(h.mockCreate).toHaveBeenCalledWith(expect.objectContaining({ scope: { kind: "event", eventId } }));
  });

  it("writes nothing when the token no longer resolves (archived or foreign event)", async () => {
    const refused = new Error("This event is archived and read-only");
    h.mockResolveScope.mockRejectedValue(refused);
    const result = await createScholarship(TOKEN, { userId: "u1", promoCode: "X", discountAmount: 10 });
    expect(result).toEqual({ success: false, error: refused });
    expect(h.mockCreate).not.toHaveBeenCalled();
  });

  it("maps conflict / validation / upstream errors", async () => {
    h.mockCreate.mockResolvedValue({ ok: false, code: "conflict", error: "duplicate" });
    let result = await createScholarship(TOKEN, { userId: "u1", promoCode: "X", discountAmount: 1 });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBeInstanceOf(Errors.ConflictError);

    h.mockCreate.mockResolvedValue({ ok: false, code: "validation", error: "bad" });
    result = await createScholarship(TOKEN, { userId: "u1", promoCode: "X", discountAmount: 1 });
    if (!result.success) expect(result.error).toBeInstanceOf(Errors.ValidationError);

    h.mockCreate.mockResolvedValue({ ok: false, code: "upstream", error: "givebutter" });
    result = await createScholarship(TOKEN, { userId: "u1", promoCode: "X", discountAmount: 1 });
    if (!result.success) expect(result.error).toBeInstanceOf(Errors.ValidationError);
  });

  it("createScholarshipFromForm validates and forwards the form fields", async () => {
    const formData = new FormData();
    formData.set("user_id", "u1");
    formData.set("promo_code", "camp50");
    formData.set("discount_amount", "50");
    await createScholarshipFromForm(TOKEN, formData);
    expect(h.mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ promoCode: "camp50" }) }),
    );
  });
});

describe("updateScholarshipStatus", () => {
  it("delegates to the shared write and tracks", async () => {
    const result = await updateScholarshipStatus("sch-1", "used");
    expect(result.success).toBe(true);
    expect(h.mockUpdateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", scholarshipId: "sch-1", status: "used" }),
    );
    expect(h.mockTrack).toHaveBeenCalledWith("u1", "updated", { scholarshipId: "sch-1", status: "used" });
  });

  it("maps a conflict to ConflictError", async () => {
    h.mockUpdateStatus.mockResolvedValue({ ok: false, code: "conflict", error: "bad transition" });
    const result = await updateScholarshipStatus("sch-1", "used");
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBeInstanceOf(Errors.ConflictError);
  });

  it("markScholarshipExpired / reactivateScholarship reuse the status path", async () => {
    await markScholarshipExpired("sch-1");
    await reactivateScholarship("sch-1");
    expect(h.mockUpdateStatus).toHaveBeenNthCalledWith(1, expect.objectContaining({ status: "expired" }));
    expect(h.mockUpdateStatus).toHaveBeenNthCalledWith(2, expect.objectContaining({ status: "assigned" }));
  });
});

describe("deleteScholarship", () => {
  it("delegates and invalidates", async () => {
    const result = await deleteScholarship("sch-1");
    expect(result.success).toBe(true);
    expect(h.mockDelete).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", scholarshipId: "sch-1" }));
    expect(h.mockInvalidateScholarships).toHaveBeenCalled();
  });
});

describe("a scholarship in an archived event (ADR-132 read-only)", () => {
  /** Stands in for EventReadOnlyError: this file mocks the errors module. */
  class ArchivedEventError extends Error {}
  const archived = new ArchivedEventError("This event is archived and read-only");

  beforeEach(() => {
    h.mockAssertScholarshipWritable.mockRejectedValue(archived);
  });

  it.each(["assigned", "expired"] as const)("refuses a status change to %s before the write", async (status) => {
    const result = await updateScholarshipStatus("sch-1", status);

    expect(result).toEqual({ success: false, error: archived });
    expect(h.mockAssertScholarshipWritable).toHaveBeenCalledWith("org-1", "sch-1");
    expect(h.mockUpdateStatus).not.toHaveBeenCalled();
    expect(h.mockInvalidateScholarships).not.toHaveBeenCalled();
    expect(h.mockTrack).not.toHaveBeenCalled();
  });

  it("still marks a scholarship used: a succeeded payment's follow-up is never blocked", async () => {
    const result = await updateScholarshipStatus("sch-1", "used");

    expect(result.success).toBe(true);
    expect(h.mockAssertScholarshipWritable).not.toHaveBeenCalled();
    expect(h.mockUpdateStatus).toHaveBeenCalledWith(
      expect.objectContaining({ scholarshipId: "sch-1", status: "used" }),
    );
  });

  it("markScholarshipExpired / reactivateScholarship are refused through the status path", async () => {
    await markScholarshipExpired("sch-1");
    await reactivateScholarship("sch-1");

    expect(h.mockAssertScholarshipWritable).toHaveBeenCalledTimes(2);
    expect(h.mockUpdateStatus).not.toHaveBeenCalled();
  });

  it("refuses a delete before the shared write, from the action and the form", async () => {
    const result = await deleteScholarship("sch-1");
    await deleteScholarshipFromForm("sch-1");

    expect(result).toEqual({ success: false, error: archived });
    expect(h.mockAssertScholarshipWritable).toHaveBeenCalledTimes(2);
    expect(h.mockDelete).not.toHaveBeenCalled();
    expect(h.mockInvalidateScholarships).not.toHaveBeenCalled();
  });

  it("still writes an annual or published event's scholarship (the check passes)", async () => {
    h.mockAssertScholarshipWritable.mockResolvedValue(undefined);

    const updated = await updateScholarshipStatus("sch-1", "expired");
    const deleted = await deleteScholarship("sch-1");

    expect(updated.success).toBe(true);
    expect(deleted.success).toBe(true);
    expect(h.mockUpdateStatus).toHaveBeenCalledOnce();
    expect(h.mockDelete).toHaveBeenCalledOnce();
  });
});
