import { afterEach, expect, it, vi } from "vitest";

import { createClient } from "./index";

// Documents, meetings, important dates, email audiences and the calendar feed take an event scope (ADR-132).
const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const TOKEN = "33333333-3333-4333-8333-333333333333";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown = {}) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function requestedUrl(fetchMock: ReturnType<typeof vi.fn>) {
  return new URL(fetchMock.mock.calls[0][0] as string);
}

function sentBody(fetchMock: ReturnType<typeof vi.fn>) {
  return JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
}

type Client = ReturnType<typeof client>;
const client = () => createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });

it.each([
  ["documents.list", (c: Client) => c.documents.list({ eventId: EVENT_ID }), "/api/v1/documents"],
  [
    "documents.memberPage",
    (c: Client) => c.documents.memberPage({ eventId: EVENT_ID }),
    "/api/v1/members/documents/page",
  ],
  ["meetings.list", (c: Client) => c.meetings.list({ eventId: EVENT_ID }), "/api/v1/meetings"],
  ["importantDates.list", (c: Client) => c.importantDates.list({ eventId: EVENT_ID }), "/api/v1/important-dates"],
  [
    "importantDates.adminList",
    (c: Client) => c.importantDates.adminList({ eventId: EVENT_ID }),
    "/api/v1/admin/important-dates",
  ],
  [
    "emails.composerOptions",
    (c: Client) => c.emails.composerOptions({ eventId: EVENT_ID }),
    "/api/v1/email/composer-options",
  ],
  ["emails.history", (c: Client) => c.emails.history({ eventId: EVENT_ID }), "/api/v1/email/history"],
  [
    "scheduling.feed",
    (c: Client) => c.scheduling.feed("all", TOKEN, { eventId: EVENT_ID }),
    "/api/v1/scheduling/feed/all",
  ],
])("%s sends eventId as a query param", async (_name, call, path) => {
  const fetchMock = stubFetch([]);
  await call(client());
  const url = requestedUrl(fetchMock);
  expect(url.pathname).toBe(path);
  expect(url.searchParams.get("eventId")).toBe(EVENT_ID);
});

it.each([
  ["documents.create", (c: Client) => c.documents.create({ title: "Waiver", type: "waiver", eventId: EVENT_ID })],
  [
    "meetings.create",
    (c: Client) =>
      c.meetings.create({
        title: "Kickoff",
        isMandatory: false,
        targetGroup: "all_members",
        dateOptions: [{ startsAt: "2027-03-01T18:00:00.000Z" }],
        eventId: EVENT_ID,
      }),
  ],
  [
    "importantDates.adminOperation",
    (c: Client) =>
      c.importantDates.adminOperation({
        action: "create",
        input: {
          title: "Gate",
          description: "",
          date: "2027-03-02",
          endDate: null,
          category: "event",
          notifyDaysBefore: [],
        },
        eventId: EVENT_ID,
      }),
  ],
  ["emails.recipients", (c: Client) => c.emails.recipients({ isAttending: true, eventId: EVENT_ID })],
  ["emails.broadcast", (c: Client) => c.emails.broadcast({ subject: "Hi", body: "Content", eventId: EVENT_ID })],
])("%s sends eventId in the body", async (_name, call) => {
  const fetchMock = stubFetch({});
  await call(client());
  expect(sentBody(fetchMock).eventId).toBe(EVENT_ID);
});

it("feed sends the year alongside the subscription token", async () => {
  const fetchMock = stubFetch([]);
  await client().scheduling.feed("all", TOKEN, { year: 2027 });
  const url = requestedUrl(fetchMock);
  expect(url.searchParams.get("token")).toBe(TOKEN);
  expect(url.searchParams.get("year")).toBe("2027");
});

it("adminList keeps accepting a signal in its first argument and leaves it out of the URL", async () => {
  const fetchMock = stubFetch([]);
  const controller = new AbortController();
  await client().importantDates.adminList({ signal: controller.signal });
  expect(requestedUrl(fetchMock).search).toBe("");
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
});

it("feed prefers the second-argument signal", async () => {
  const fetchMock = stubFetch([]);
  const controller = new AbortController();
  await client().scheduling.feed("all", TOKEN, { year: 2027 }, { signal: controller.signal });
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
});

it("emails.history keeps accepting a signal in its first argument and leaves it out of the URL", async () => {
  const fetchMock = stubFetch({ broadcasts: [] });
  const controller = new AbortController();
  await client().emails.history({ signal: controller.signal });
  expect(requestedUrl(fetchMock).search).toBe("");
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
});
