import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { buildMemberPaymentsDomain } from "./member-payments";

vi.mock("../env", () => ({ getPlayaosApiUrl: () => "https://canonical.test/", getPlayaosApiKey: () => "pk_server" }));
beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => vi.unstubAllGlobals());
const overview = {
  year: 2026,
  duesStatus: {
    hasPaidBaseDues: true,
    hasPaidRvDues: false,
    ownsRvShelter: false,
    rvAmperage: null,
    rvType: null,
    totalPaid: 250,
  },
  payments: [{ id: "payment-1", amount: 250, paymentMethod: "card", paymentStatus: "completed", paymentDate: null }],
  donationWidgetId: null,
};
it("reads own payment overview with both credentials and preserves unknown dates", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(overview));
  const result = await buildMemberPaymentsDomain("member-jwt").getOverview();
  expect(fetch).toHaveBeenCalledWith("https://canonical.test/api/v1/members/me/payment-overview", {
    cache: "no-store",
    signal: undefined,
    headers: { Authorization: "Bearer pk_server", "X-PlayaOS-Member-Token": "member-jwt" },
  });
  expect(result.duesStatus.total_paid).toBe(250);
  expect(result.payments[0].payment_date).toBeNull();
});
it.each([401, 403, 429, 500])("fails closed on upstream %s", async (status) => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({}, { status }));
  await expect(buildMemberPaymentsDomain("jwt").getOverview()).rejects.toMatchObject({ status });
});
it("rejects incomplete successful responses instead of inventing payment state", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ payments: [] }));
  await expect(buildMemberPaymentsDomain("jwt").getOverview()).rejects.toMatchObject({ status: 502 });
});

it("requires a member token before sending a request", async () => {
  await expect(buildMemberPaymentsDomain("").getOverview()).rejects.toThrow("member token");
  expect(fetch).not.toHaveBeenCalled();
});

it("exposes the canonical overview year and preserves unknown payment status", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({ ...overview, year: 2031, payments: [{ ...overview.payments[0], paymentStatus: null }] }),
  );
  const result = await buildMemberPaymentsDomain("member-jwt").getOverviewData();
  expect(result.year).toBe(2031);
  expect(result.payments[0].paymentStatus).toBeNull();
  expect(result.payments[0].paymentDate).toBeNull();
});
it("keeps the overview's event identity and reads a missing eventId from an older API as annual", async () => {
  const eventId = "22222222-2222-4222-8222-222222222222";
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...overview, eventId }));
  expect((await buildMemberPaymentsDomain("jwt").getOverviewData()).eventId).toBe(eventId);
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(overview));
  expect((await buildMemberPaymentsDomain("jwt").getOverviewData()).eventId).toBeNull();
});
