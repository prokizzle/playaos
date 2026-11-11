import { afterEach, expect, it, vi } from "vitest";

import { createClient } from "./index";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown) {
  const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const client = () => createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });
const calledUrl = (fetchMock: ReturnType<typeof vi.fn>) => String(fetchMock.mock.calls[0]?.[0]);
const calledInit = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls[0]?.[1] as RequestInit;

it("reads the profile alone with scope=profile (playa-0i3qp.11.4.19)", async () => {
  const fetchMock = stubFetch({ profile: {}, campYear: null, yearsAttended: [], eventId: null });
  await client().members.selfProfile({ scope: "profile" });
  expect(calledUrl(fetchMock)).toBe("https://api.example/api/v1/members/me/profile?scope=profile");
});

it("keeps the unscoped and event-scoped profile reads unchanged", async () => {
  const fetchMock = stubFetch({ profile: {}, campYear: null, yearsAttended: [], eventId: null });
  await client().members.selfProfile();
  await client().members.selfProfile({ year: 2026 });
  expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
    "https://api.example/api/v1/members/me/profile",
    "https://api.example/api/v1/members/me/profile?year=2026",
  ]);
});

it("sends a profile-only save as PATCH ?scope=profile with the body unchanged", async () => {
  const fetchMock = stubFetch({ profileId: "p", year: null, eventId: null });
  const payload = { profile: { bio: "hi" }, yearsAttended: [2024] };
  await client().members.updateSelfProfile(payload, { scope: "profile" });
  expect(calledUrl(fetchMock)).toBe("https://api.example/api/v1/members/me/profile?scope=profile");
  expect(calledInit(fetchMock).method).toBe("PATCH");
  expect(JSON.parse(String(calledInit(fetchMock).body))).toEqual(payload);
});

it("keeps the unscoped save URL unchanged", async () => {
  const fetchMock = stubFetch({ profileId: "p", year: 2026, eventId: null });
  await client().members.updateSelfProfile({ profile: { bio: "hi" } });
  expect(calledUrl(fetchMock)).toBe("https://api.example/api/v1/members/me/profile");
});
