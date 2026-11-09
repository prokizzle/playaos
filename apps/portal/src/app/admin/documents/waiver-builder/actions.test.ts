import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-auth/context", () => {
  const ctx = {
    orgId: "org-1",
    profileId: "profile-1",
    userId: "user-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "admin" as const,
    email: "admin@example.com",
  };
  return {
    requireOrgContext: vi.fn().mockResolvedValue(ctx),
    requireAdminContext: vi.fn().mockResolvedValue(ctx),
  };
});

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { documents: vi.fn() },
}));

vi.mock("@/lib/request-event-context", () => ({
  resolveRenderedAdminEvent: vi.fn().mockResolvedValue({ id: "event-1", startDate: "2030-08-01" }),
}));

const mockComparisonYear = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventComparisonYear: mockComparisonYear,
}));

const txUpdateWhere = vi.fn();
const txUpdateSet = vi.fn(() => ({ where: txUpdateWhere }));
const txUpdate = vi.fn(() => ({ set: txUpdateSet }));

const txSelectWhere = vi.fn();
const txSelectFrom = vi.fn(() => ({ where: txSelectWhere }));
const txSelect = vi.fn(() => ({ from: txSelectFrom }));

const txInsertReturning = vi.fn();
const txInsertValues = vi.fn(() => ({ returning: txInsertReturning }));
const txInsert = vi.fn(() => ({ values: txInsertValues }));
const txExecute = vi.fn();

const tx = { update: txUpdate, select: txSelect, insert: txInsert, execute: txExecute };
const transaction = vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => await cb(tx));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: (cb: (t: typeof tx) => Promise<unknown>) => transaction(cb) },
}));

import { requireAdminContext } from "@playa-os/portal-auth/context";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { resolveRenderedAdminEvent } from "@/lib/request-event-context";

import { publishWaiver } from "./actions";

const VALID_CONTENT: WaiverContent = {
  title: "2026 Camp Waiver",
  sections: [{ id: "s1", heading: "Risk", body: "I understand.", required: true }],
};

beforeEach(() => {
  vi.clearAllMocks();
  txSelectWhere.mockResolvedValue([{ next: 3 }]);
  txInsertReturning.mockResolvedValue([{ id: "doc-1", version: 3 }]);
  txExecute.mockResolvedValue([]);
  txUpdateWhere.mockResolvedValue(undefined);
  vi.mocked(resolveRenderedAdminEvent).mockResolvedValue({ id: "event-1", startDate: "2030-08-01" } as never);
  mockComparisonYear.mockReset().mockResolvedValue(2030);
});

describe("publishWaiver", () => {
  it("runs in a transaction: deactivates prior active waiver, computes next version, inserts active row", async () => {
    const result = await publishWaiver("event-1", { content: VALID_CONTENT });

    // The rendered event is reauthorized, never reread from the shared preference.
    expect(resolveRenderedAdminEvent).toHaveBeenCalledWith(expect.anything(), "event-1", "manage");
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(txExecute).toHaveBeenCalledTimes(1);
    expect(txUpdate).toHaveBeenCalled();
    expect(txSelect).toHaveBeenCalled();
    expect(txInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        name: "2026 Camp Waiver",
        documentType: "waiver",
        eventId: "event-1",
        year: 2030,
        isActive: true,
        publishedAt: expect.any(String),
        source: "generated",
        version: 3,
        content: VALID_CONTENT,
        requiresEsignature: true,
      }),
    );
    expect(result).toEqual({ success: true, data: { id: "doc-1", version: 3 } });
    expect(invalidate.documents).toHaveBeenCalledWith("org-1");
  });

  it("stamps the comparison year the builder previews, not the clock: an undated 2025 event in 2026", async () => {
    vi.useFakeTimers({ now: new Date("2026-03-01T00:00:00Z"), shouldAdvanceTime: true });
    try {
      vi.mocked(resolveRenderedAdminEvent).mockResolvedValue({ id: "event-legacy", startDate: null } as never);
      mockComparisonYear.mockResolvedValue(2025);

      const result = await publishWaiver("event-legacy", { content: VALID_CONTENT });

      expect(result.success).toBe(true);
      expect(mockComparisonYear).toHaveBeenCalledWith("org-1", "event-legacy", null);
      expect(txInsertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-legacy", year: 2025 }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns VALIDATION, publishing nothing, when the event has no comparison year", async () => {
    vi.mocked(resolveRenderedAdminEvent).mockResolvedValue({ id: "event-undated", startDate: null } as never);
    mockComparisonYear.mockResolvedValue(null);

    const result = await publishWaiver("event-undated", { content: VALID_CONTENT });

    expect(result).toMatchObject({ success: false, code: "VALIDATION" });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("starts at version 1 when no prior waiver exists", async () => {
    txSelectWhere.mockResolvedValueOnce([{ next: 1 }]);
    txInsertReturning.mockResolvedValueOnce([{ id: "doc-2", version: 1 }]);

    const result = await publishWaiver("event-1", { content: VALID_CONTENT });

    expect(txInsertValues).toHaveBeenCalledWith(expect.objectContaining({ version: 1 }));
    expect(result).toEqual({ success: true, data: { id: "doc-2", version: 1 } });
  });

  it("returns FORBIDDEN when requireAdminContext rejects", async () => {
    vi.mocked(requireAdminContext).mockRejectedValueOnce(new ForbiddenError("Admin role required"));

    const result = await publishWaiver("event-1", { content: VALID_CONTENT });

    expect(result).toEqual({ success: false, error: "Admin role required", code: "FORBIDDEN" });
    expect(transaction).not.toHaveBeenCalled();
    expect(invalidate.documents).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when content has no title", async () => {
    const result = await publishWaiver("event-1", { content: { title: "", sections: VALID_CONTENT.sections } });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when content has no sections", async () => {
    const result = await publishWaiver("event-1", { content: { title: "T", sections: [] } });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when no event is selected", async () => {
    vi.mocked(resolveRenderedAdminEvent).mockResolvedValueOnce(undefined as never);

    const result = await publishWaiver("event-1", { content: VALID_CONTENT });

    expect(result).toEqual({
      success: false,
      error: "Select an event before publishing a waiver.",
      code: "VALIDATION",
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(invalidate.documents).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when the insert does not return a row", async () => {
    txInsertReturning.mockResolvedValueOnce([]);

    const result = await publishWaiver("event-1", { content: VALID_CONTENT });

    expect(result).toEqual({ success: false, error: "Failed to publish waiver", code: "VALIDATION" });
    expect(invalidate.documents).not.toHaveBeenCalled();
  });
});
