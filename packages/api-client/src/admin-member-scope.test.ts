/** ADR-132 scope on the admin member operation, detail and export. */
import { afterEach, expect, it, vi } from "vitest";

import { createClient } from "./index";

const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const PROFILE_ID = "33333333-3333-4333-8333-333333333333";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const requestedUrl = (fetchMock: ReturnType<typeof vi.fn>) => new URL(fetchMock.mock.calls[0][0] as string);
const client = () => createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });

it("adminDetail and adminExport send eventId as a query param", async () => {
  const detail = stubFetch({ profile: {}, campYear: null, yearsAttended: [] });
  await client().members.adminDetail(PROFILE_ID, { eventId: EVENT_ID });
  expect(requestedUrl(detail).pathname).toBe(`/api/v1/members/admin/${PROFILE_ID}/detail`);
  expect(requestedUrl(detail).searchParams.get("eventId")).toBe(EVENT_ID);

  const exported = stubFetch({ data: [] });
  await client().members.adminExport({ eventId: EVENT_ID });
  expect(requestedUrl(exported).pathname).toBe("/api/v1/members/admin/export");
  expect(requestedUrl(exported).searchParams.get("eventId")).toBe(EVENT_ID);
});

it("adminExport keeps a year and sends no scope when called bare", async () => {
  const withYear = stubFetch({ data: [] });
  await client().members.adminExport({ year: 2027 });
  expect(requestedUrl(withYear).searchParams.get("year")).toBe("2027");

  const bare = stubFetch({ data: [] });
  await client().members.adminExport();
  expect(requestedUrl(bare).search).toBe("");
});

it("adminOperation sends eventId in the body", async () => {
  const fetchMock = stubFetch({ success: true });
  await client().members.adminOperation({
    action: "attendance",
    profileId: PROFILE_ID,
    attendanceResponse: "attending",
    eventId: EVENT_ID,
  });
  const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
  expect(JSON.parse(init?.body as string)).toMatchObject({ action: "attendance", eventId: EVENT_ID });
});
