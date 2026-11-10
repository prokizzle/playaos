import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requireFinanceOrgCaller: vi.fn(),
  dismiss: vi.fn(),
  rerun: vi.fn(),
  logInfo: vi.fn(),
  invalidate: { adminUnattributedPayments: vi.fn(), adminPayments: vi.fn() },
}));

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { marker: "dbAdmin" } }));
vi.mock("@/lib/finance-payments-scope", () => ({ requireFinanceOrgCaller: h.requireFinanceOrgCaller }));
vi.mock("@playa-os/portal-data/payments/unattributed-queue", () => ({
  DISMISS_NOTE_MAX_LENGTH: 500,
  dismissUnattributedPayment: h.dismiss,
  rerunUnattributedPayment: h.rerun,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: h.invalidate }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logInfo: h.logInfo, logError: vi.fn(), logWarning: vi.fn() }));

import { dismissUnattributed, rerunUnattributed } from "./actions";

const KEY = "crowded-attribution:0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";

beforeEach(() => {
  vi.clearAllMocks();
  h.requireFinanceOrgCaller.mockReset().mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });
  h.dismiss.mockReset().mockResolvedValue(true);
  h.rerun.mockReset().mockResolvedValue({ kind: "attributed" });
});

describe("dismissUnattributed (playa-0i3qp.11.69)", () => {
  it("dismisses as the gated admin with a trimmed note, then logs and invalidates", async () => {
    await expect(dismissUnattributed({ markerKey: KEY, note: "  duplicate  " })).resolves.toEqual({
      success: true,
      data: { dismissed: true },
    });
    expect(h.dismiss).toHaveBeenCalledWith(
      { marker: "dbAdmin" },
      { orgId: "org-1", markerKey: KEY, profileId: "admin-1", note: "duplicate" },
    );
    expect(h.logInfo).toHaveBeenCalledWith(
      "Unattributed payment dismissed",
      expect.objectContaining({ extra: { orgId: "org-1", markerKey: KEY, profileId: "admin-1" } }),
    );
    expect(h.invalidate.adminUnattributedPayments).toHaveBeenCalled();
  });

  it("stores an empty note as null", async () => {
    await dismissUnattributed({ markerKey: KEY, note: "   " });
    expect(h.dismiss).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ note: null }));
  });

  it("reports a marker that is no longer open", async () => {
    h.dismiss.mockResolvedValue(false);
    await expect(dismissUnattributed({ markerKey: KEY })).resolves.toMatchObject({ success: false, code: "NOT_FOUND" });
    expect(h.invalidate.adminUnattributedPayments).not.toHaveBeenCalled();
  });

  it("refuses a note over the limit without writing", async () => {
    await expect(dismissUnattributed({ markerKey: KEY, note: "x".repeat(501) })).resolves.toMatchObject({
      success: false,
    });
    expect(h.dismiss).not.toHaveBeenCalled();
  });

  it.each([
    ["an admin without the finance role", new ForbiddenError("Finance role required")],
    ["a plain member", new ForbiddenError("Admin access required")],
  ])("forbids %s, before any write", async (_who, refusal) => {
    h.requireFinanceOrgCaller.mockRejectedValue(refusal);
    await expect(dismissUnattributed({ markerKey: KEY })).resolves.toMatchObject({ success: false, code: "FORBIDDEN" });
    await expect(rerunUnattributed({ markerKey: KEY })).resolves.toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(h.dismiss).not.toHaveBeenCalled();
    expect(h.rerun).not.toHaveBeenCalled();
  });
});

describe("rerunUnattributed (playa-0i3qp.11.69)", () => {
  it("re-runs in the caller's org and invalidates the queue and the ledger", async () => {
    await expect(rerunUnattributed({ markerKey: KEY })).resolves.toEqual({
      success: true,
      data: { kind: "attributed" },
    });
    expect(h.rerun).toHaveBeenCalledWith({ marker: "dbAdmin" }, "org-1", KEY);
    expect(h.logInfo).toHaveBeenCalledWith(
      "Unattributed payment re-run",
      expect.objectContaining({ extra: expect.objectContaining({ outcome: "attributed", profileId: "admin-1" }) }),
    );
    expect(h.invalidate.adminUnattributedPayments).toHaveBeenCalled();
    expect(h.invalidate.adminPayments).toHaveBeenCalled();
  });

  it("returns a refusal without invalidating anything", async () => {
    h.rerun.mockResolvedValue({ kind: "refused", reason: "refunded" });
    await expect(rerunUnattributed({ markerKey: KEY })).resolves.toEqual({
      success: true,
      data: { kind: "refused", reason: "refunded" },
    });
    expect(h.invalidate.adminPayments).not.toHaveBeenCalled();
  });

  it("refuses an empty marker key", async () => {
    await expect(rerunUnattributed({ markerKey: " " })).resolves.toMatchObject({ success: false });
    expect(h.rerun).not.toHaveBeenCalled();
  });
});
