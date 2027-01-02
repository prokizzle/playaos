import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "./client.js";

const client = createClient({ baseUrl: "https://camp.example", apiKey: "camp-key" }).withMember("member-token");

describe("cutover member-bound transport", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => Promise.resolve(new Response("{}"))),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps member authorization and encodes application ids for writes", async () => {
    await client.admin.applications.workflow("id/with slash", {
      action: "transition",
      to: "approved",
      activateMemberOnApproval: true,
    });
    expect(fetch).toHaveBeenCalledWith(
      "https://camp.example/api/v1/admin/applications/id%2Fwith%20slash/workflow",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer camp-key",
          "X-PlayaOS-Member-Token": "member-token",
        }),
        body: JSON.stringify({ action: "transition", to: "approved", activateMemberOnApproval: true }),
      }),
    );
  });

  it("sends partial onboarding state without inventing profile fields", async () => {
    await client.members.updateOnboarding({ attendanceResponse: "not_attending", year: 2027 });
    expect(fetch).toHaveBeenCalledWith(
      "https://camp.example/api/v1/members/me/onboarding",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ attendanceResponse: "not_attending", year: 2027 }),
      }),
    );
  });

  it("sends the camp-year operations that make a year active", async () => {
    for (const operation of [
      { action: "activate", year: 2028 },
      { action: "close", year: 2027, startNext: true },
    ] as const) {
      await client.bookkeeping.adminOperation(operation);
      expect(fetch).toHaveBeenLastCalledWith(
        "https://camp.example/api/v1/admin/bookkeeping/operations",
        expect.objectContaining({ method: "POST", body: JSON.stringify(operation) }),
      );
    }
  });

  it("passes payer request year and decision ids through the scoped endpoints", async () => {
    await client.shelters.pendingPayerRequests({ year: 2027 });
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("https://camp.example/api/v1/shelters/payer-requests?year=2027");
    const payload = { shelterId: "shelter", decisions: [{ assignmentId: "request", approved: false }] };
    await client.shelters.resolvePayerRequests(payload);
    expect(fetch).toHaveBeenLastCalledWith(
      "https://camp.example/api/v1/shelters/payer-requests/resolve",
      expect.objectContaining({ method: "POST", body: JSON.stringify(payload) }),
    );
  });

  it("propagates failed writes without retrying another backend", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Forbidden", code: "FORBIDDEN" }), { status: 403 }),
    );
    await expect(
      client.admin.applications.sendMessage("app", { subject: "Review", body: "Hello" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sends scheduling settings operations and the interviewer feed token through their routes", async () => {
    await client.scheduling.adminSettings();
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("https://camp.example/api/v1/admin/scheduling/settings");
    await client.scheduling.adminOperation({ action: "rotate_feed" });
    expect(fetch).toHaveBeenLastCalledWith(
      "https://camp.example/api/v1/admin/scheduling/settings",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "rotate_feed" }) }),
    );
    await client.scheduling.feed("interviewer/1", "tok en");
    expect(vi.mocked(fetch).mock.lastCall?.[0]).toBe(
      "https://camp.example/api/v1/scheduling/feed/interviewer%2F1?token=tok+en",
    );
  });

  it("targets the camp settings, Givebutter catalog and widget admin routes", async () => {
    await client.campSettings.catalogOperation({
      action: "set_active_tier",
      tier: "base_dues",
      campaignId: 1,
      itemId: 2,
    });
    expect(fetch).toHaveBeenLastCalledWith(
      "https://camp.example/api/v1/admin/givebutter-catalog",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 }),
      }),
    );
    await client.campSettings.widgetOperation({ action: "toggle", id: "w1", isActive: false });
    expect(fetch).toHaveBeenLastCalledWith(
      "https://camp.example/api/v1/admin/givebutter-widgets",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ action: "toggle", id: "w1", isActive: false }),
      }),
    );
    await client.campSettings.update({ action: "slot_limits", limits: { tent: 4 } });
    expect(vi.mocked(fetch).mock.lastCall?.[0]).toBe("https://camp.example/api/v1/admin/camp-settings");
    await client.campSettings.admin();
    expect(vi.mocked(fetch).mock.lastCall?.[0]).toBe("https://camp.example/api/v1/admin/camp-settings");
    expect(vi.mocked(fetch).mock.lastCall?.[1]).not.toHaveProperty("body");
  });

  it("reads application workflow options and activity with encoded parameters", async () => {
    await client.admin.applications.workflowOptions({ q: "a b", excludeUserId: "u1" });
    expect(vi.mocked(fetch).mock.lastCall?.[0]).toBe(
      "https://camp.example/api/v1/admin/applications/workflow-options?q=a+b&excludeUserId=u1",
    );
    await client.admin.applications.workflowOptions({ q: "a", eventId: "e1" });
    expect(vi.mocked(fetch).mock.lastCall?.[0]).toBe(
      "https://camp.example/api/v1/admin/applications/workflow-options?q=a&eventId=e1",
    );
    await client.admin.applications.activity("app/1");
    expect(vi.mocked(fetch).mock.lastCall?.[0]).toBe("https://camp.example/api/v1/admin/applications/app%2F1/activity");
  });

  it("releases a stuck invitation delivery claim for one application", async () => {
    await client.emails.releaseInvitationDelivery("app/1");
    expect(fetch).toHaveBeenLastCalledWith(
      "https://camp.example/api/v1/email/delivery/applications/app%2F1/release",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("lets member attendance target the active camp year by omitting year", async () => {
    await client.members.adminOperation({ action: "attendance", profileId: "p1", attendanceResponse: "attending" });
    expect(fetch).toHaveBeenLastCalledWith(
      expect.stringContaining("/api/v1/members/admin"),
      expect.objectContaining({
        body: JSON.stringify({ action: "attendance", profileId: "p1", attendanceResponse: "attending" }),
      }),
    );
  });
});
