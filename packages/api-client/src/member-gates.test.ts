import { afterEach, expect, it, vi } from "vitest";

import { createClient } from "./client";

afterEach(() => vi.unstubAllGlobals());
it("reads fresh self gates through the authenticated SDK", async () => {
  const plan = { year: 2027, steps: [], nextGate: null, remainingCount: 0, totalCount: 0 };
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(plan)));
  vi.stubGlobal("fetch", fetchMock);
  const client = createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member-jwt" });
  expect(await client.members.gates()).toEqual(plan);
  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.example/api/v1/members/me/gates",
    expect.objectContaining({
      cache: "no-store",
      headers: expect.objectContaining({ "X-PlayaOS-Member-Token": "member-jwt" }),
    }),
  );
});
it("does not reuse bootstrap snapshots after a completion mutation", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  await createClient({
    baseUrl: "https://api.example",
    apiKey: "pk_test",
    memberToken: "member-jwt",
  }).members.bootstrap();
  expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ cache: "no-store" }));
});
it.each([
  ["gates", "/members/me/gates"],
  ["bootstrap", "/members/me/bootstrap"],
  ["dashboard", "/members/me/dashboard"],
] as const)("sends the event scope on %s (ADR-132)", async (method, path) => {
  // A fresh Response per call: a body can be read only once.
  const fetchMock = vi.fn().mockImplementation(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  const client = createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member-jwt" });
  await client.members[method]({ eventId: "00000000-0000-4000-8000-0000000000aa" });
  await client.members[method]({ year: 2027 });
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    `https://api.example/api/v1${path}?eventId=00000000-0000-4000-8000-0000000000aa`,
    `https://api.example/api/v1${path}?year=2027`,
  ]);
});
it("keeps a legacy signal passed in the first argument", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
  const controller = new AbortController();
  const client = createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member-jwt" });
  await client.members.dashboard({ signal: controller.signal });
  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.example/api/v1/members/me/dashboard",
    expect.objectContaining({ signal: controller.signal }),
  );
});
