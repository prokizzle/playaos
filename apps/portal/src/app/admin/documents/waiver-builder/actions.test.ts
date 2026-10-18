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

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: vi.fn().mockResolvedValue({ year: 2030 }),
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
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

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
  vi.mocked(getActiveYear).mockResolvedValue({ year: 2030 });
});

describe("publishWaiver", () => {
  it("runs in a transaction: deactivates prior active waiver, computes next version, inserts active row", async () => {
    const result = await publishWaiver({ content: VALID_CONTENT });

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(txExecute).toHaveBeenCalledTimes(1);
    expect(txUpdate).toHaveBeenCalled();
    expect(txSelect).toHaveBeenCalled();
    expect(getActiveYear).toHaveBeenCalledWith("org-1");
    expect(txInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        name: "2026 Camp Waiver",
        documentType: "waiver",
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

  it("starts at version 1 when no prior waiver exists", async () => {
    txSelectWhere.mockResolvedValueOnce([{ next: 1 }]);
    txInsertReturning.mockResolvedValueOnce([{ id: "doc-2", version: 1 }]);

    const result = await publishWaiver({ content: VALID_CONTENT });

    expect(txInsertValues).toHaveBeenCalledWith(expect.objectContaining({ version: 1 }));
    expect(result).toEqual({ success: true, data: { id: "doc-2", version: 1 } });
  });

  it("returns FORBIDDEN when requireAdminContext rejects", async () => {
    vi.mocked(requireAdminContext).mockRejectedValueOnce(new ForbiddenError("Admin role required"));

    const result = await publishWaiver({ content: VALID_CONTENT });

    expect(result).toEqual({ success: false, error: "Admin role required", code: "FORBIDDEN" });
    expect(transaction).not.toHaveBeenCalled();
    expect(invalidate.documents).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when content has no title", async () => {
    const result = await publishWaiver({ content: { title: "", sections: VALID_CONTENT.sections } });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when content has no sections", async () => {
    const result = await publishWaiver({ content: { title: "T", sections: [] } });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when no active year is configured", async () => {
    vi.mocked(getActiveYear).mockResolvedValueOnce(null);

    const result = await publishWaiver({ content: VALID_CONTENT });

    expect(result).toEqual({
      success: false,
      error: "No active year configured for this organization",
      code: "VALIDATION",
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(invalidate.documents).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when the insert does not return a row", async () => {
    txInsertReturning.mockResolvedValueOnce([]);

    const result = await publishWaiver({ content: VALID_CONTENT });

    expect(result).toEqual({ success: false, error: "Failed to publish waiver", code: "VALIDATION" });
    expect(invalidate.documents).not.toHaveBeenCalled();
  });
});
