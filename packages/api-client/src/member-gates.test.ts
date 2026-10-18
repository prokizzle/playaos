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
