/** ADR-132 scope on the application reads: `eventId` / `year` reach the query string unchanged. */
import { afterEach, expect, it, vi } from "vitest";

import { createClient } from "./index";

const EVENT_ID = "22222222-2222-4222-8222-222222222222";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const requestedUrl = (fetchMock: ReturnType<typeof vi.fn>) => new URL(fetchMock.mock.calls[0][0] as string);
const client = () => createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });
type Client = ReturnType<typeof client>;
const page = { data: [], nextCursor: null };

it.each([
  ["applications.list", (c: Client) => c.applications.list({ eventId: EVENT_ID }), "/api/v1/applications", page],
  [
    "admin.applications.list",
    (c: Client) => c.admin.applications.list({ eventId: EVENT_ID }),
    "/api/v1/admin/applications",
    page,
  ],
  [
    "admin.applications.capacity",
    (c: Client) => c.admin.applications.capacity({ eventId: EVENT_ID }),
    "/api/v1/admin/applications/capacity",
    { atCapacity: false, current: 0, limit: 0 },
  ],
])("%s sends eventId as a query param", async (_name, call, path, body) => {
  const fetchMock = stubFetch(body);
  await call(client());
  const url = requestedUrl(fetchMock);
  expect(url.pathname).toBe(path);
  expect(url.searchParams.get("eventId")).toBe(EVENT_ID);
  expect(url.searchParams.has("year")).toBe(false);
});

it("admin.applications.capacity sends year when given, and no query params when called bare", async () => {
  const fetchMock = stubFetch({ atCapacity: false, current: 0, limit: 0 });
  await client().admin.applications.capacity({ year: 2027 });
  expect(requestedUrl(fetchMock).searchParams.get("year")).toBe("2027");

  const bare = stubFetch({ atCapacity: false, current: 0, limit: 0 });
  await client().admin.applications.capacity();
  expect(requestedUrl(bare).search).toBe("");
});
