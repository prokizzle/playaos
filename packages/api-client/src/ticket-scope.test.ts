/** ADR-132 scope on the ticket and vehicle-pass admin calls. */
import { afterEach, expect, it, vi } from "vitest";

import { createClient } from "./index";

const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const requestedUrl = (fetchMock: ReturnType<typeof vi.fn>) => new URL(fetchMock.mock.calls[0][0] as string);
const client = () => createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });

it("tickets.adminList sends eventId as a query param", async () => {
  const fetchMock = stubFetch({ data: [], nextCursor: null });
  await client().tickets.adminList({ eventId: EVENT_ID });
  expect(requestedUrl(fetchMock).pathname).toBe("/api/v1/tickets/admin");
  expect(requestedUrl(fetchMock).searchParams.get("eventId")).toBe(EVENT_ID);
});

it.each([
  ["tickets", (c: ReturnType<typeof client>) => c.tickets.upsertForEvent(MEMBER_ID, EVENT_ID, { ticketStatus: null })],
  [
    "vehicle-passes",
    (c: ReturnType<typeof client>) => c.vehiclePasses.upsertForEvent(MEMBER_ID, EVENT_ID, { vehiclePassStatus: null }),
  ],
])("%s upsertForEvent PUTs the event path", async (segment, call) => {
  const fetchMock = stubFetch({});
  await call(client());
  expect(requestedUrl(fetchMock).pathname).toBe(`/api/v1/members/${MEMBER_ID}/events/${EVENT_ID}/${segment}`);
  expect((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.method).toBe("PUT");
});

it.each([
  ["tickets", (c: ReturnType<typeof client>) => c.tickets.upsertForEvent(MEMBER_ID, EVENT_ID, {}, { year: 2027 })],
  [
    "vehicle-passes",
    (c: ReturnType<typeof client>) => c.vehiclePasses.upsertForEvent(MEMBER_ID, EVENT_ID, {}, { year: 2027 }),
  ],
])("%s upsertForEvent sends year as a query param, and omits it when unset", async (_segment, call) => {
  const fetchMock = stubFetch({});
  await call(client());
  expect(requestedUrl(fetchMock).searchParams.get("year")).toBe("2027");
  const bare = stubFetch({});
  await client().tickets.upsertForEvent(MEMBER_ID, EVENT_ID, {});
  expect(requestedUrl(bare).searchParams.has("year")).toBe(false);
});
