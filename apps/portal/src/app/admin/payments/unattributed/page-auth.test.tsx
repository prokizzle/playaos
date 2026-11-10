import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getFinanceOrgCaller: vi.fn(),
  list: vi.fn(),
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("@/lib/finance-payments-scope", () => ({ getFinanceOrgCaller: h.getFinanceOrgCaller }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { marker: "dbAdmin" } }));
vi.mock("@playa-os/portal-data/payments/unattributed-queue", () => ({ listUnattributedPayments: h.list }));
vi.mock("next/navigation", () => ({ redirect: h.redirect }));
vi.mock("./actions", () => ({ dismissUnattributed: vi.fn(), rerunUnattributed: vi.fn() }));
vi.mock("./unattributed-queue", () => ({ UnattributedQueue: () => null }));

const { default: UnattributedPaymentsPage } = await import("./page");

describe("unattributed payments page gate (playa-0i3qp.11.69)", () => {
  beforeEach(() => {
    h.getFinanceOrgCaller.mockReset();
    h.list.mockReset().mockResolvedValue([]);
    h.redirect.mockClear();
  });

  it("redirects a caller without the finance role, before reading the queue", async () => {
    h.getFinanceOrgCaller.mockResolvedValue(null);

    await expect(UnattributedPaymentsPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(h.redirect).toHaveBeenCalledWith("/admin");
    expect(h.list).not.toHaveBeenCalled();
  });

  it("propagates the admin gate's refusal of a plain member, before reading the queue", async () => {
    h.getFinanceOrgCaller.mockRejectedValue(new Error("Admin access required"));

    await expect(UnattributedPaymentsPage()).rejects.toThrow("Admin access required");
    expect(h.list).not.toHaveBeenCalled();
  });

  it("reads only the caller's org", async () => {
    h.getFinanceOrgCaller.mockResolvedValue({ orgId: "org-1", profileId: "admin-1" });

    await UnattributedPaymentsPage();
    expect(h.list).toHaveBeenCalledWith({ marker: "dbAdmin" }, "org-1");
  });
});
