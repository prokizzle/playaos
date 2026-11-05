import { afterEach, expect, it, vi } from "vitest";

import { ApiClientError, createClient, type MemberPaymentsOverview } from "./index";

afterEach(() => vi.unstubAllGlobals());
const overview: MemberPaymentsOverview = {
  year: 2027,
  eventId: null,
  duesStatus: {
    hasPaidBaseDues: false,
    hasPaidRvDues: false,
    ownsRvShelter: true,
    rvAmperage: null,
    rvType: null,
    totalPaid: 0,
  },
  payments: [{ id: "payment", amount: 0, paymentMethod: null, paymentStatus: "pending", paymentDate: null }],
  donationWidgetId: null,
};
it("reads the acting member's uncached overview through the public SDK with both credentials", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(overview)));
  vi.stubGlobal("fetch", fetchMock);
  const controller = new AbortController();
  const base = createClient({ baseUrl: "https://api.example", apiKey: "pk_test" });
  const client = base.withMember("verified-member-jwt");
  expect(await client.members.paymentOverview({ signal: controller.signal })).toEqual(overview);
  expect(fetchMock).toHaveBeenCalledWith("https://api.example/api/v1/members/me/payment-overview", {
    cache: "no-store",
    signal: controller.signal,
    headers: expect.objectContaining({
      Authorization: "Bearer pk_test",
      "X-PlayaOS-Member-Token": "verified-member-jwt",
    }),
  });
});
it("preserves nullable historical fields and explicit zero amounts without claiming settlement", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(overview))));
  const client = createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });
  const result = await client.members.paymentOverview();
  expect(result.duesStatus.hasPaidBaseDues).toBe(false);
  expect(result.duesStatus.totalPaid).toBe(0);
  expect(result.payments[0]).toEqual({
    id: "payment",
    amount: 0,
    paymentMethod: null,
    paymentStatus: "pending",
    paymentDate: null,
  });
  expect(result.donationWidgetId).toBeNull();
});
it.each([401, 403, 429, 503])(
  "preserves API error status %s rather than returning an empty paid overview",
  async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "Payment overview unavailable", code: "PAYMENT_READ_FAILED" }), {
          status,
        }),
      ),
    );
    const client = createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });
    const pending = client.members.paymentOverview();
    await expect(pending).rejects.toBeInstanceOf(ApiClientError);
    await expect(pending).rejects.toMatchObject({ status, code: "PAYMENT_READ_FAILED" });
  },
);
it("keeps a request-bound member token out of the base client", async () => {
  const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify(overview))));
  vi.stubGlobal("fetch", fetchMock);
  const base = createClient({ baseUrl: "https://api.example", apiKey: "pk_test" });
  await base.withMember("acting-member").members.paymentOverview();
  await base.members.paymentOverview();
  expect(fetchMock.mock.calls[0][1].headers["X-PlayaOS-Member-Token"]).toBe("acting-member");
  expect(fetchMock.mock.calls[1][1].headers["X-PlayaOS-Member-Token"]).toBeUndefined();
});
