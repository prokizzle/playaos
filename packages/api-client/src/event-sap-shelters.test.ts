import { afterEach, expect, it, vi } from "vitest";

import { createClient } from "./index";

const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const ID = "33333333-3333-4333-8333-333333333333";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown = {}) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function requestedUrl(fetchMock: ReturnType<typeof vi.fn>) {
  return new URL(fetchMock.mock.calls[0][0] as string);
}

function requestedBody(fetchMock: ReturnType<typeof vi.fn>) {
  return JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
}

type Client = ReturnType<typeof client>;
const client = () => createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });
const scope = { eventId: EVENT_ID };

it.each([
  ["sap.roster", (c: Client) => c.sap.roster(scope), "/api/v1/sap/roster"],
  ["sap.allocation.get", (c: Client) => c.sap.allocation.get(scope), "/api/v1/sap/allocation"],
  ["sap.dayAllocations.list", (c: Client) => c.sap.dayAllocations.list(scope), "/api/v1/sap/day-allocations"],
  [
    "sap.dayAllocations.remove",
    (c: Client) => c.sap.dayAllocations.remove(ID, scope),
    `/api/v1/sap/day-allocations/${ID}`,
  ],
  ["sap.assignments.list", (c: Client) => c.sap.assignments.list(scope), "/api/v1/sap/assignments"],
  ["shelters.list", (c: Client) => c.shelters.list(scope), "/api/v1/shelters"],
  ["shelters.adminList", (c: Client) => c.shelters.adminList(scope), "/api/v1/shelters/admin"],
  ["shelters.get", (c: Client) => c.shelters.get(ID, scope), `/api/v1/shelters/${ID}`],
  ["shelters.memberPage", (c: Client) => c.shelters.memberPage(scope), "/api/v1/members/me/shelters"],
  [
    "shelters.pendingPayerRequests",
    (c: Client) => c.shelters.pendingPayerRequests(scope),
    "/api/v1/shelters/payer-requests",
  ],
  ["shelters.join", (c: Client) => c.shelters.join(ID, scope), `/api/v1/shelters/${ID}/join`],
  ["shelters.leave", (c: Client) => c.shelters.leave(ID, scope), `/api/v1/shelter-assignments/${ID}`],
  ["shelters.requestJoin", (c: Client) => c.shelters.requestJoin(ID, scope), `/api/v1/shelters/${ID}/request-join`],
  [
    "shelters.inviteCandidates",
    (c: Client) => c.shelters.inviteCandidates(ID, scope),
    `/api/v1/shelters/${ID}/invite-candidates`,
  ],
  [
    "shelters.deleteForMember",
    (c: Client) => c.shelters.deleteForMember(ID, scope),
    `/api/v1/members/me/shelters/${ID}`,
  ],
])("%s sends eventId as a query param", async (_name, call, path) => {
  const fetchMock = stubFetch({ data: [], items: [], nextCursor: null });
  await call(client());
  const url = requestedUrl(fetchMock);
  expect(url.pathname).toBe(path);
  expect(url.searchParams.get("eventId")).toBe(EVENT_ID);
});

it.each([
  ["sap.assignments.remove", (c: Client) => c.sap.assignments.remove(ID, scope)],
  ["shelters.invite", (c: Client) => c.shelters.invite(ID, "invitee", scope)],
  ["shelters.respond", (c: Client) => c.shelters.respond(ID, true, scope)],
  ["shelters.requestPayer", (c: Client) => c.shelters.requestPayer({ payerUserId: ID, ...scope })],
  [
    "shelters.createForMember",
    (c: Client) => c.shelters.createForMember({ shelterType: "tent", maxOccupants: 2, ...scope }),
  ],
  ["shelters.adminOperation", (c: Client) => c.shelters.adminOperation({ action: "delete", shelterId: ID, ...scope })],
])("%s sends eventId in the body", async (_name, call) => {
  const fetchMock = stubFetch({ ok: true });
  await call(client());
  expect(requestedUrl(fetchMock).searchParams.has("eventId")).toBe(false);
  expect(requestedBody(fetchMock).eventId).toBe(EVENT_ID);
});

it("legacy first-argument signals still abort and never reach the URL", async () => {
  const fetchMock = stubFetch({ items: [] });
  const controller = new AbortController();
  await client().sap.assignments.list({ signal: controller.signal });
  expect(requestedUrl(fetchMock).search).toBe("");
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
});

it("id-keyed removes keep accepting a signal in their second argument", async () => {
  const fetchMock = stubFetch({ ok: true });
  const controller = new AbortController();
  await client().sap.dayAllocations.remove(ID, { signal: controller.signal });
  expect(requestedUrl(fetchMock).search).toBe("");
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
});

it("the second-argument signal wins over a legacy one and the year is sent", async () => {
  const fetchMock = stubFetch();
  const legacy = new AbortController();
  const current = new AbortController();
  await client().sap.allocation.get({ year: 2027, signal: legacy.signal }, { signal: current.signal });
  expect(requestedUrl(fetchMock).searchParams.get("year")).toBe("2027");
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal: current.signal });
});
