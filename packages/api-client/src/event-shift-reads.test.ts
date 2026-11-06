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

function postedBody(fetchMock: ReturnType<typeof vi.fn>) {
  return JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
}

const client = () => createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });
type Client = ReturnType<typeof client>;

it.each([
  ["shifts.list", (c: Client) => c.shifts.list({ eventId: EVENT_ID, publishedOnly: true }), "/api/v1/shifts"],
  ["shifts.adminList", (c: Client) => c.shifts.adminList({ eventId: EVENT_ID, limit: 100 }), "/api/v1/shifts/admin"],
  ["shifts.planner", (c: Client) => c.shifts.planner({ eventId: EVENT_ID }), "/api/v1/admin/shifts/planner"],
  [
    "shifts.mobile",
    (c: Client) => c.shifts.mobile({ type: "available", date: "2027-08-30", eventId: EVENT_ID }),
    "/api/v1/members/shifts/mobile",
  ],
  ["shifts.memberView", (c: Client) => c.shifts.memberView({ eventId: EVENT_ID }), "/api/v1/members/shifts/view"],
])("%s sends eventId as a query param", async (_name, call, path) => {
  const fetchMock = stubFetch({ data: [], nextCursor: null });
  await call(client());
  const url = requestedUrl(fetchMock);
  expect(url.pathname).toBe(path);
  expect(url.searchParams.get("eventId")).toBe(EVENT_ID);
});

it("shifts.list sends a year-only scope unchanged", async () => {
  const fetchMock = stubFetch({ data: [], nextCursor: null });
  await client().shifts.list({ year: 2027 });
  expect(requestedUrl(fetchMock).search).toBe("?year=2027");
});

it("memberView keeps accepting a signal in its first argument and leaves it out of the URL", async () => {
  const fetchMock = stubFetch();
  const controller = new AbortController();
  await client().shifts.memberView({ signal: controller.signal });
  expect(requestedUrl(fetchMock).search).toBe("");
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
});

it("memberView prefers the second-argument signal and sends the year", async () => {
  const fetchMock = stubFetch();
  const controller = new AbortController();
  await client().shifts.memberView({ year: 2027 }, { signal: controller.signal });
  expect(requestedUrl(fetchMock).searchParams.get("year")).toBe("2027");
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
});

it.each([
  [
    "create_shift",
    {
      action: "create_shift",
      shiftTypeId: "t",
      shiftDate: "2027-08-30",
      startTime: "09:00",
      endTime: "12:00",
      maxSlots: 4,
      eventId: EVENT_ID,
    },
  ],
  ["clear_day", { action: "clear_day", date: "2027-08-30", year: 2027 }],
  ["copy_day", { action: "copy_day", sourceDate: "2027-08-30", targetDate: "2027-08-31", eventId: EVENT_ID }],
] as const)("adminOperation %s posts its scope in the body", async (_name, payload) => {
  const fetchMock = stubFetch();
  await client().shifts.adminOperation(payload);
  expect(requestedUrl(fetchMock).pathname).toBe("/api/v1/admin/shifts/operations");
  expect(postedBody(fetchMock)).toEqual(payload);
});

it("adminWorkflow publish posts its scope in the body", async () => {
  const fetchMock = stubFetch();
  await client().shifts.adminWorkflow({ action: "publish", eventId: EVENT_ID });
  expect(postedBody(fetchMock)).toEqual({ action: "publish", eventId: EVENT_ID });
});
