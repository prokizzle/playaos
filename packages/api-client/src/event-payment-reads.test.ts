import { afterEach, expect, it, vi } from "vitest";

import { createClient } from "./index";

const EVENT_ID = "22222222-2222-4222-8222-222222222222";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown = {}) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function requestedUrl(fetchMock: ReturnType<typeof vi.fn>) {
  return new URL(fetchMock.mock.calls[0][0] as string);
}

const client = () => createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });

it.each([
  ["dues.list", (c: ReturnType<typeof client>) => c.dues.list({ eventId: EVENT_ID }), "/api/v1/dues"],
  [
    "payments.adminPage",
    (c: ReturnType<typeof client>) => c.payments.adminPage({ eventId: EVENT_ID }),
    "/api/v1/admin/payments/page",
  ],
  [
    "payments.adminSummary",
    (c: ReturnType<typeof client>) => c.payments.adminSummary({ eventId: EVENT_ID }),
    "/api/v1/admin/payments/summary",
  ],
  [
    "payments.exportMonarch",
    (c: ReturnType<typeof client>) => c.payments.exportMonarch({ eventId: EVENT_ID }),
    "/api/v1/admin/payments/export",
  ],
  [
    "members.paymentOverview",
    (c: ReturnType<typeof client>) => c.members.paymentOverview({ eventId: EVENT_ID }),
    "/api/v1/members/me/payment-overview",
  ],
])("%s sends eventId as a query param", async (_name, call, path) => {
  const fetchMock = stubFetch({ data: [], nextCursor: null });
  await call(client());
  const url = requestedUrl(fetchMock);
  expect(url.pathname).toBe(path);
  expect(url.searchParams.get("eventId")).toBe(EVENT_ID);
});

it("adminSummary keeps accepting a signal in its first argument and leaves it out of the URL", async () => {
  const fetchMock = stubFetch();
  const controller = new AbortController();
  await client().payments.adminSummary({ signal: controller.signal });
  expect(requestedUrl(fetchMock).search).toBe("");
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
});

it("paymentOverview prefers the second-argument signal and sends the year", async () => {
  const fetchMock = stubFetch();
  const controller = new AbortController();
  await client().members.paymentOverview({ year: 2027 }, { signal: controller.signal });
  expect(requestedUrl(fetchMock).searchParams.get("year")).toBe("2027");
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
});
