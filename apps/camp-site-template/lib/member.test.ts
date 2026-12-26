import { ApiClientError, createClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CONFIGURED_ENV, fakeClient } from "@/test/fake-client";

import { loadDashboard, verifyMember } from "./member";

vi.mock("@playaos/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playaos/api-client")>()),
  createClient: vi.fn(),
}));

const me = { id: "profile-1", orgId: "org-1", name: "Rae", email: "rae@example.org", role: "member" };

let fake: ReturnType<typeof fakeClient>;
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  fake = fakeClient();
  vi.mocked(createClient).mockReset().mockReturnValue(fake.asClient());
  fake.client.org.get.mockResolvedValue({ id: "org-1" });
  fake.member.members.get.mockResolvedValue(me);
});

describe("verifyMember", () => {
  it("is unconfigured without an API key", async () => {
    expect(await verifyMember("token", {})).toEqual({ status: "unconfigured", missing: ["PLAYAOS_API_KEY"] });
  });

  it("resolves the member through the API with the member token", async () => {
    const result = await verifyMember("token-abc", CONFIGURED_ENV);
    expect(fake.client.withMember).toHaveBeenCalledWith("token-abc");
    expect(fake.member.members.get).toHaveBeenCalledWith("me");
    expect(result).toMatchObject({
      status: "ok",
      member: { profileId: "profile-1", orgId: "org-1", name: "Rae", email: "rae@example.org", role: "member" },
    });
  });

  it("refuses a profile from another camp", async () => {
    fake.member.members.get.mockResolvedValue({ ...me, orgId: "org-2" });
    expect(await verifyMember("t", CONFIGURED_ENV)).toEqual({ status: "forbidden", reason: "other-camp" });
  });

  it("refuses an applicant", async () => {
    fake.member.members.get.mockResolvedValue({ ...me, role: "applicant" });
    expect(await verifyMember("t", CONFIGURED_ENV)).toEqual({ status: "forbidden", reason: "not-a-member" });
  });

  it("treats a 401 as signed out and anything else as unavailable", async () => {
    fake.member.members.get.mockRejectedValue(new ApiClientError(401, "UNAUTHORIZED", "expired"));
    expect(await verifyMember("t", CONFIGURED_ENV)).toEqual({ status: "signed-out" });

    fake.member.members.get.mockRejectedValue(new ApiClientError(503, "UNAVAILABLE", "down"));
    expect(await verifyMember("t", CONFIGURED_ENV)).toEqual({
      status: "unavailable",
      message: "PlayaOS answered 503. Try again shortly.",
    });
  });

  it("reports a refused org key as a site problem, not as the member being signed out", async () => {
    // A bad org key fails both calls; sending the member back to sign-in would fail the same way every time.
    fake.client.org.get.mockRejectedValue(new ApiClientError(401, "UNAUTHORIZED", "bad key"));
    fake.member.members.get.mockRejectedValue(new ApiClientError(401, "UNAUTHORIZED", "bad key"));
    expect(await verifyMember("t", CONFIGURED_ENV)).toEqual({
      status: "unavailable",
      message: "PlayaOS refused this site's credentials.",
    });
  });
});

describe("loadDashboard", () => {
  const memberClient = () => fake.member as unknown as Parameters<typeof loadDashboard>[0];

  it("scopes the dashboard to the chosen event", async () => {
    fake.member.members.dashboard.mockResolvedValue({ upcomingShiftCount: 0 });
    expect(await loadDashboard(memberClient(), "event-1")).toEqual({ status: "ok", data: { upcomingShiftCount: 0 } });
    expect(fake.member.members.dashboard).toHaveBeenCalledWith({ eventId: "event-1" });
  });

  it("sends no scope when no event is chosen", async () => {
    fake.member.members.dashboard.mockResolvedValue({});
    await loadDashboard(memberClient(), null);
    expect(fake.member.members.dashboard).toHaveBeenCalledWith(undefined);
  });

  it("turns 409 EVENT_REQUIRED into a choice of events", async () => {
    const candidates = [
      { id: "a", name: "Spring build", startDate: null, endDate: null },
      { id: "b", name: "The burn", startDate: null, endDate: null },
    ];
    fake.member.members.dashboard.mockRejectedValue(
      new ApiClientError(409, "EVENT_REQUIRED", "pick one", undefined, { candidates }),
    );
    expect(await loadDashboard(memberClient(), null)).toEqual({
      status: "event-required",
      candidates: [
        { id: "a", name: "Spring build" },
        { id: "b", name: "The burn" },
      ],
    });
  });

  it("reports a 409 without usable candidates as unavailable", async () => {
    fake.member.members.dashboard.mockRejectedValue(new ApiClientError(409, "EVENT_REQUIRED", "pick one"));
    expect((await loadDashboard(memberClient(), null)).status).toBe("unavailable");
  });
});
