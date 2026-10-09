import { afterEach, expect, it, vi } from "vitest";

import { createClient } from "./client.js";

afterEach(() => vi.unstubAllGlobals());

it("sends seven-tab sync with both camp and acting member credentials", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ year: 2026, tabs: [] }))));
  const client = createClient({ baseUrl: "https://api.example", apiKey: "pk_live_test" }).withMember("member-jwt");
  expect(await client.bookkeeping.syncGoogleSheets()).toEqual({ year: 2026, tabs: [] });
  expect(fetch).toHaveBeenCalledWith(
    "https://api.example/api/v1/admin/bookkeeping/sheets/sync",
    expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({
        Authorization: "Bearer pk_live_test",
        "X-PlayaOS-Member-Token": "member-jwt",
      }),
    }),
  );
});

it("encodes the summer event identity for attendee reads", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("[]")));
  const client = createClient({ baseUrl: "https://api.example", apiKey: "pk_live_test" }).withMember("member-jwt");
  await client.summerCamp.listAttendees("event/path");
  expect(fetch).toHaveBeenCalledWith(
    "https://api.example/api/v1/summer-camp/events/event%2Fpath/attendees",
    expect.anything(),
  );
});

it("keeps webhook match identity in a validated request payload", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"queued":true}')));
  const client = createClient({ baseUrl: "https://api.example", apiKey: "pk_live_test" }).withMember("member-jwt");
  await client.admin.webhooks.match("log/id", { kind: "candidate", profileId: "profile-id" });
  expect(fetch).toHaveBeenCalledWith(
    "https://api.example/api/v1/admin/webhooks/log%2Fid/match",
    expect.objectContaining({ method: "POST", body: JSON.stringify({ kind: "candidate", profileId: "profile-id" }) }),
  );
});

it("keeps organizer year explicit and subjects server derived", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"ok":true}')));
  const client = createClient({ baseUrl: "https://api.example", apiKey: "pk_live_test" }).withMember("member-jwt");
  await client.packing.placements.place({ slug: "shelter/rebar", containerId: "bin-id", year: 2026 });
  expect(fetch).toHaveBeenCalledWith(
    "https://api.example/api/v1/packing/placements",
    expect.objectContaining({
      method: "PUT",
      body: JSON.stringify({ slug: "shelter/rebar", containerId: "bin-id", year: 2026 }),
    }),
  );
});
