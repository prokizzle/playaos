import { ApiClientError, createClient } from "@playaos/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONFIGURED_ENV, fakeClient } from "@/test/fake-client";

import { GET as camp } from "./camp/route";
import { GET as dashboard } from "./dashboard/route";
import { GET as events } from "./events/route";
import { GET as me } from "./me/route";

vi.mock("@playaos/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playaos/api-client")>()),
  createClient: vi.fn(),
}));

const EVENT = "0b5d2f4e-6c1a-4f3e-9d7b-2a8c1e5f3b90";
const authed = (path: string) =>
  new Request(`https://camp.example.org${path}`, { headers: { Authorization: "Bearer member-token" } });

let fake: ReturnType<typeof fakeClient>;
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  for (const [name, value] of Object.entries(CONFIGURED_ENV)) vi.stubEnv(name, value);
  fake = fakeClient();
  vi.mocked(createClient).mockReset().mockReturnValue(fake.asClient());
  fake.client.org.get.mockResolvedValue({ id: "org-1", name: "Camp Lantern", slug: "camp-lantern", logoUrl: null });
  fake.member.members.get.mockResolvedValue({
    id: "p1",
    orgId: "org-1",
    name: "Rae",
    email: "r@x.org",
    role: "member",
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("/api/app/v1 (mobile backend)", () => {
  it("never caches", async () => {
    expect((await camp()).headers.get("cache-control")).toBe("no-store");
  });

  it("serves the camp profile, falling back to site branding when PlayaOS is down", async () => {
    expect(await (await camp()).json()).toMatchObject({
      camp: { id: "org-1", name: "Camp Lantern" },
      source: "playaos",
    });
    fake.client.org.get.mockRejectedValue(new TypeError("offline"));
    expect(await (await camp()).json()).toMatchObject({ camp: { id: null }, source: "site-config" });
  });

  it("answers 503 for events when PlayaOS cannot", async () => {
    fake.client.events.list.mockRejectedValue(new TypeError("offline"));
    expect((await events()).status).toBe(503);
  });

  it("requires the member's bearer token", async () => {
    expect((await me(new Request("https://camp.example.org/api/app/v1/me"))).status).toBe(401);
    expect(fake.client.withMember).not.toHaveBeenCalled();
  });

  it("returns the verified member", async () => {
    const response = await me(authed("/api/app/v1/me"));
    expect(response.status).toBe(200);
    expect(fake.client.withMember).toHaveBeenCalledWith("member-token");
    expect(await response.json()).toEqual({
      member: { profileId: "p1", orgId: "org-1", name: "Rae", email: "r@x.org", role: "member" },
    });
  });

  it("maps a refused token to 401 and another camp's member to 403", async () => {
    fake.member.members.get.mockRejectedValueOnce(new ApiClientError(401, "UNAUTHORIZED", "expired"));
    expect((await me(authed("/api/app/v1/me"))).status).toBe(401);
    fake.member.members.get.mockResolvedValueOnce({ id: "p1", orgId: "org-2", role: "member" });
    expect((await me(authed("/api/app/v1/me"))).status).toBe(403);
  });

  it("rejects a malformed event id before calling PlayaOS", async () => {
    expect((await dashboard(authed("/api/app/v1/dashboard?eventId=../admin"))).status).toBe(400);
    expect(fake.member.members.dashboard).not.toHaveBeenCalled();
  });

  it("serves the event-scoped dashboard and passes EVENT_REQUIRED through as 409", async () => {
    fake.member.members.dashboard.mockResolvedValueOnce({ upcomingShiftCount: 2 });
    const ok = await dashboard(authed(`/api/app/v1/dashboard?eventId=${EVENT}`));
    expect(await ok.json()).toEqual({ dashboard: { upcomingShiftCount: 2 } });
    expect(fake.member.members.dashboard).toHaveBeenCalledWith({ eventId: EVENT });

    fake.member.members.dashboard.mockRejectedValueOnce(
      new ApiClientError(409, "EVENT_REQUIRED", "pick", undefined, { candidates: [{ id: EVENT, name: "Burn" }] }),
    );
    const conflict = await dashboard(authed("/api/app/v1/dashboard"));
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({ error: "event_required", candidates: [{ id: EVENT, name: "Burn" }] });
  });
});
