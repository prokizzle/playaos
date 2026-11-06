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

type Client = ReturnType<typeof client>;
const client = () => createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });

it.each([
  ["logistics.summary", (c: Client) => c.logistics.summary({ eventId: EVENT_ID }), "/api/v1/logistics/summary"],
  ["logistics.headcount", (c: Client) => c.logistics.headcount({ eventId: EVENT_ID }), "/api/v1/logistics/headcount"],
  [
    "logistics.unsureDates",
    (c: Client) => c.logistics.unsureDates({ eventId: EVENT_ID }),
    "/api/v1/logistics/unsure-dates",
  ],
  [
    "logistics.breakdowns",
    (c: Client) => c.logistics.breakdowns({ eventId: EVENT_ID }),
    "/api/v1/logistics/breakdowns",
  ],
  [
    "reports.dashboard",
    (c: Client) => c.reports.dashboard({ eventId: EVENT_ID, asOf: "2027-06-01" }),
    "/api/v1/reports/dashboard",
  ],
  ["reports.buildStrike", (c: Client) => c.reports.buildStrike({ eventId: EVENT_ID }), "/api/v1/reports/build-strike"],
  ["bookkeeping.summary", (c: Client) => c.bookkeeping.summary({ eventId: EVENT_ID }), "/api/v1/bookkeeping/summary"],
  [
    "bookkeeping.exportPreview",
    (c: Client) => c.bookkeeping.exportPreview({ eventId: EVENT_ID }),
    "/api/v1/bookkeeping/export-preview",
  ],
  [
    "bookkeeping.syncGoogleSheets",
    (c: Client) => c.bookkeeping.syncGoogleSheets({ eventId: EVENT_ID }),
    "/api/v1/admin/bookkeeping/sheets/sync",
  ],
])("%s sends eventId as a query param", async (_name, call, path) => {
  const fetchMock = stubFetch({ data: [], nextCursor: null });
  await call(client());
  const url = requestedUrl(fetchMock);
  expect(url.pathname).toBe(path);
  expect(url.searchParams.get("eventId")).toBe(EVENT_ID);
});

it("keeps year-only logistics and report calls compatible", async () => {
  const fetchMock = stubFetch({ data: [] });
  await client().reports.buildStrike({ year: 2026 });
  const url = requestedUrl(fetchMock);
  expect(url.searchParams.get("year")).toBe("2026");
  expect(url.searchParams.has("eventId")).toBe(false);
});

it.each([
  ["logistics.breakdowns", (c: Client, signal: AbortSignal) => c.logistics.breakdowns({ signal })],
  ["bookkeeping.syncGoogleSheets", (c: Client, signal: AbortSignal) => c.bookkeeping.syncGoogleSheets({ signal })],
])("%s still accepts a signal in its first argument and leaves it out of the URL", async (_name, call) => {
  const fetchMock = stubFetch();
  const controller = new AbortController();
  await call(client(), controller.signal);
  expect(requestedUrl(fetchMock).search).toBe("");
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
});

it("syncGoogleSheets posts with no body and the scope in the query", async () => {
  const fetchMock = stubFetch({ year: 2027, eventId: EVENT_ID, tabs: [] });
  await client().bookkeeping.syncGoogleSheets({ year: 2027 });
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST" });
  expect(requestedUrl(fetchMock).searchParams.get("year")).toBe("2027");
});
