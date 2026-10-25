import { createClient } from "@playaos/api-client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recordManualPayment, reloadDuesRecords } from "./actions";
const mocks = vi.hoisted(() => ({ session: vi.fn(), year: vi.fn(), page: vi.fn(), write: vi.fn(), snapshot: vi.fn() }));
vi.mock("@/lib/playaos/session", () => ({ getSession: mocks.session }));
vi.mock("@/lib/playaos/admin-context", () => ({ readAdminCampYear: mocks.year }));
vi.mock("@/lib/playaos/admin-dues", () => ({ readAdminDuesSnapshot: mocks.snapshot }));
const id = "00000000-0000-4000-8000-000000000001";
const previous = { ok: false as const, reason: "" };
function form(overrides: Record<string, string> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    payerId: id,
    amount: "10",
    paymentMethod: "cash",
    expectedScope: "camp:admin:2027",
    ...overrides,
  }))
    data.set(key, value);
  return data;
}
beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.year.mockResolvedValue(2027);
  mocks.session.mockResolvedValue({
    claims: { orgId: "camp", profileId: "admin" },
    client: { payments: { adminPage: mocks.page, adminOperation: mocks.write } },
  });
  mocks.page.mockResolvedValue({
    year: 2027,
    membersForPayment: [{ id, name: "Member", email: "member@test.com", balance: 10 }],
  });
  mocks.write.mockResolvedValue({ success: true });
});
afterEach(() => vi.unstubAllGlobals());
it("denies writes and reads without a current admin session", async () => {
  mocks.session.mockResolvedValue(null);
  expect((await recordManualPayment(previous, form())).ok).toBe(false);
  expect((await reloadDuesRecords("camp:admin:2027")).ok).toBe(false);
  expect(mocks.write).not.toHaveBeenCalled();
});
it("rejects stale actor or year before any payment API access", async () => {
  for (const expectedScope of ["camp:other:2027", "camp:admin:2026"]) {
    expect((await recordManualPayment(previous, form({ expectedScope }))).ok).toBe(false);
    expect((await reloadDuesRecords(expectedScope)).ok).toBe(false);
  }
  expect(mocks.page).not.toHaveBeenCalled();
  expect(mocks.write).not.toHaveBeenCalled();
  expect(mocks.snapshot).not.toHaveBeenCalled();
});
it("rejects targets absent from the canonical eligible payer projection", async () => {
  mocks.page.mockResolvedValue({ year: 2027, membersForPayment: [] });
  expect((await recordManualPayment(previous, form())).ok).toBe(false);
  expect(mocks.write).not.toHaveBeenCalled();
});
it("writes year-bound canonical manual payments and rejects invalid or provider methods", async () => {
  expect((await recordManualPayment(previous, form())).ok).toBe(true);
  expect(mocks.write).toHaveBeenCalledWith({
    action: "manual_payment",
    payerId: id,
    amount: 10,
    method: "cash",
    year: 2027,
  });
  const invalidPatches: Record<string, string>[] = [{ amount: "Infinity" }, { amount: "0" }, { paymentMethod: "givebutter" }];
  for (const patch of invalidPatches)
    expect((await recordManualPayment(previous, form(patch))).ok).toBe(false);
  expect(mocks.write).toHaveBeenCalledTimes(1);
});
it("does not acknowledge uncertain writes or failed canonical reads", async () => {
  mocks.write.mockRejectedValue(new Error("timeout"));
  mocks.snapshot.mockRejectedValue(new Error("outage"));
  expect((await recordManualPayment(previous, form())).ok).toBe(false);
  expect((await reloadDuesRecords("camp:admin:2027")).ok).toBe(false);
});
it("dispatches the real current v1 ledger operation with bound credentials", async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async (url: string) =>
      Response.json(
        url.includes("/page?") ? { year: 2027, membersForPayment: [{ id }] } : { success: true, paymentId: id },
      ),
    );
  vi.stubGlobal("fetch", fetch);
  mocks.session.mockResolvedValue({
    claims: { orgId: "camp", profileId: "admin" },
    client: createClient({ baseUrl: "https://api.test", apiKey: "camp-key" }).withMember("admin-token"),
  });
  expect((await recordManualPayment(previous, form())).ok).toBe(true);
  expect(fetch).toHaveBeenLastCalledWith(
    "https://api.test/api/v1/admin/payments/operations",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ action: "manual_payment", payerId: id, amount: 10, method: "cash", year: 2027 }),
      headers: expect.objectContaining({ Authorization: "Bearer camp-key", "X-PlayaOS-Member-Token": "admin-token" }),
    }),
  );
});
