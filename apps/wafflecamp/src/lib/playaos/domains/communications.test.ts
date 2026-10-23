import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { track } from "@/lib/analytics";

import { buildCommunicationsDomain } from "./communications";

vi.mock("@/lib/cache", () => ({ invalidate: { adminEmail: vi.fn(), adminEmailDelivery: vi.fn() } }));
vi.mock("@/lib/analytics", () => ({
  track: vi.fn(),
  EVENTS: { BROADCAST_SENT: "broadcast", SEGMENT_BROADCAST_SENT: "segment" },
}));
function client(value: unknown) {
  return () => value as PlayaOSClient;
}
describe("communications API facade", () => {
  it("reports queued push recipients without claiming delivery", async () => {
    const dispatch = vi.fn().mockResolvedValue({ queued: true, recipientCount: 12 });
    const domain = buildCommunicationsDomain(client({ notifications: { dispatch } }), "playaos");
    const input = { audience: "member" as const, title: "Meeting", body: "Tonight" };
    await expect(domain.sendPushNotification(input)).resolves.toEqual({ sent: 12, queued: true });
    expect(dispatch).toHaveBeenCalledWith(input);
  });
  it("preserves filter JSON validation and does not send on malformed input", async () => {
    const getClient = vi.fn();
    const data = new FormData();
    data.set("filter", "{");
    await expect(buildCommunicationsDomain(getClient, "playaos").sendBroadcast(data)).resolves.toEqual({
      error: "Invalid filter JSON",
    });
    expect(getClient).not.toHaveBeenCalled();
  });
  it("submits parsed filters and returns delivery counts", async () => {
    const broadcast = vi.fn().mockResolvedValue({ success: true, sent: 2, failed: 0, total: 2 });
    const domain = buildCommunicationsDomain(
      client({ emails: { broadcast }, members: { get: vi.fn().mockResolvedValue({ id: "admin" }) } }),
      "playaos",
    );
    const data = new FormData();
    data.set("subject", "Camp update");
    data.set("body", "<p>Hello</p>");
    data.set("filter", JSON.stringify({ tagIds: ["tag"] }));
    await expect(domain.sendBroadcast(data)).resolves.toEqual({ success: true, sent: 2, failed: 0, total: 2 });
    expect(broadcast).toHaveBeenCalledWith({
      subject: "Camp update",
      body: "<p>Hello</p>",
      filter: { tagIds: ["tag"] },
    });
  });
  it("preserves queued broadcast status without recording a sent event", async () => {
    vi.mocked(track).mockClear();
    const queued = { success: true, status: "queued", broadcastId: "job", sent: 0, failed: 0, total: 42 };
    const domain = buildCommunicationsDomain(
      client({
        emails: { broadcast: vi.fn().mockResolvedValue(queued) },
        members: { get: vi.fn().mockResolvedValue({ id: "admin" }) },
      }),
      "playaos",
    );
    const data = new FormData();
    data.set("subject", "Update");
    data.set("body", "News");
    await expect(domain.sendBroadcast(data)).resolves.toEqual(queued);
    expect(track).not.toHaveBeenCalled();
  });
  it("never falls back to legacy transport on broadcast failure", async () => {
    const broadcast = vi.fn().mockRejectedValue(new Error("Provider unavailable"));
    const domain = buildCommunicationsDomain(
      client({ emails: { broadcast }, members: { get: vi.fn().mockResolvedValue({ id: "admin" }) } }),
      "playaos",
    );
    const data = new FormData();
    data.set("subject", "Update");
    data.set("body", "News");
    await expect(domain.sendBroadcast(data)).resolves.toEqual({ error: "Provider unavailable" });
    expect(broadcast).toHaveBeenCalledTimes(1);
  });
  it("maps history nullable metadata without discarding queue status", async () => {
    const list = vi.fn().mockResolvedValue([
      {
        id: "n",
        category: "admin_broadcast",
        title: "Hi",
        body: "News",
        data: null,
        status: "queued",
        error: null,
        sentAt: null,
        createdAt: "today",
      },
    ]);
    const domain = buildCommunicationsDomain(client({ notifications: { list } }), "playaos");
    await expect(domain.getNotificationHistory()).resolves.toEqual([
      {
        id: "n",
        category: "admin_broadcast",
        title: "Hi",
        body: "News",
        data: {},
        status: "queued",
        error: null,
        sent_at: null,
        created_at: "today",
      },
    ]);
  });
});
