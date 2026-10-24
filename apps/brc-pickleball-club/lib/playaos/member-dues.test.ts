import * as Sentry from "@sentry/nextjs";
import type { DuesStatus } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("./client", () => ({ playaos: {} }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
import { getMyDues, outstandingBalance } from "./member";
const org = vi.fn();
const list = vi.fn();
const ctx = { claims: { profileId: "self", orgId: "camp" }, client: { org: { get: org }, dues: { list } } };
const row = (overrides: Partial<DuesStatus> = {}): DuesStatus => ({
  userId: "self",
  year: 2027,
  paymentStatus: "outstanding",
  amountOwed: "40.00",
  amountPaid: "10.00",
  balance: "30.00",
  ...overrides,
});
beforeEach(() => {
  vi.clearAllMocks();
  org.mockReset().mockResolvedValue({ id: "camp", configuredActiveCampYear: 2027 });
  list.mockReset().mockResolvedValue({ data: [row()], nextCursor: null });
});
it("uses the verified actor's configured year and exhausts all dues pages", async () => {
  list
    .mockResolvedValueOnce({ data: [row()], nextCursor: "second" })
    .mockResolvedValueOnce({ data: [row({ balance: "20.00" })], nextCursor: null });
  const rows = await getMyDues(ctx);
  expect(rows).toHaveLength(2);
  expect(list.mock.calls).toEqual([
    [{ userId: "self", year: 2027, cursor: undefined }],
    [{ userId: "self", year: 2027, cursor: "second" }],
  ]);
  expect(outstandingBalance(rows)).toBe(50);
});
it.each([undefined, null, 0, NaN])(
  "refuses missing/invalid configured years (%s), never the legacy fallback",
  async (configuredActiveCampYear) => {
    org.mockResolvedValue({ id: "camp", configuredActiveCampYear, activeCampYear: 2099 });
    await expect(getMyDues(ctx)).rejects.toThrow("dues year");
    expect(list).not.toHaveBeenCalled();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  },
);
it("refuses a camp configuration from another org", async () => {
  org.mockResolvedValue({ id: "other", configuredActiveCampYear: 2027 });
  await expect(getMyDues(ctx)).rejects.toThrow("does not match");
  expect(list).not.toHaveBeenCalled();
});
it.each([{ userId: "other" }, { year: 2026 }])(
  "rejects mismatched financial rows %j instead of claiming no dues",
  async (override) => {
    list.mockResolvedValue({ data: [row(override)], nextCursor: null });
    await expect(getMyDues(ctx)).rejects.toThrow("do not match");
  },
);
it("keeps outages as failures and does not return an empty financial success", async () => {
  list.mockRejectedValue(new Error("API unavailable"));
  await expect(getMyDues(ctx)).rejects.toThrow("API unavailable");
});
it.each([null, "", " ", "unknown", "NaN", "Infinity", "1e2"])(
  "does not treat an unknown balance as zero (%s)",
  (balance) => {
    expect(outstandingBalance([row({ balance })])).toBeNull();
  },
);
it("keeps known balances and credits distinct from missing money", () => {
  expect(outstandingBalance([row({ balance: "0.00" })])).toBe(0);
  expect(outstandingBalance([row({ balance: "-10.00" }), row({ balance: "25.50" })])).toBe(25.5);
});
