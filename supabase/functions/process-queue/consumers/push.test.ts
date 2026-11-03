// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildExpoMessages,
  chunkTokens,
  isExpoPushToken,
  parsePushMessage,
  prefsAllowCategory,
  processPushMessage,
  tokensToDeactivate,
} from "./push";

const ORG = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const ENV: Record<string, string | undefined> = {};

beforeEach(() => {
  ENV.SUPABASE_URL = "https://sb.example.co";
  ENV.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
  vi.stubGlobal("Deno", { env: { get: (k: string) => ENV[k] } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("parsePushMessage", () => {
  it("requires a UUID orgId", () => {
    expect(() => parsePushMessage({ title: "t", body: "b", category: "c", userIds: [USER] })).toThrow(/Invalid orgId/);
  });

  it("requires userIds and/or role", () => {
    expect(() => parsePushMessage({ orgId: ORG, title: "t", body: "b", category: "c" })).toThrow(/userIds and\/or role/);
  });

  it("rejects userIds that filter to zero valid UUIDs", () => {
    expect(() =>
      parsePushMessage({ orgId: ORG, title: "t", body: "b", category: "c", userIds: ["not-a-uuid"], role: "member" }),
    ).toThrow(/no valid UUIDs/);
  });

  it("carries an event-scoped push's eventId into the notification data", () => {
    const EVENT = "33333333-3333-4333-8333-333333333333";
    const parsed = parsePushMessage({
      orgId: ORG,
      title: "Hi",
      body: "There",
      category: "test",
      userIds: [USER],
      data: { screen: "shifts" },
      eventId: EVENT,
    });
    expect(parsed.eventId).toBe(EVENT);
    expect(parsed.data).toEqual({ screen: "shifts", eventId: EVENT });
  });

  it("rejects an event-scoped push that targets an org-wide role", () => {
    expect(() =>
      parsePushMessage({
        orgId: ORG,
        title: "Hi",
        body: "There",
        category: "test",
        role: "member",
        eventId: "33333333-3333-4333-8333-333333333333",
      }),
    ).toThrow(/role targeting is org-wide/);
  });

  it("rejects an event-scoped push that adds an org-wide role to its userIds", () => {
    expect(() =>
      parsePushMessage({
        orgId: ORG,
        title: "Hi",
        body: "There",
        category: "test",
        userIds: [USER],
        role: "member",
        eventId: "33333333-3333-4333-8333-333333333333",
      }),
    ).toThrow(/role targeting is org-wide/);
  });

  it("accepts a valid payload", () => {
    expect(parsePushMessage({ orgId: ORG, title: "Hi", body: "There", category: "test", userIds: [USER] })).toEqual({
      orgId: ORG,
      title: "Hi",
      body: "There",
      category: "test",
      userIds: [USER],
      role: undefined,
      data: undefined,
      eventId: undefined,
      retryCount: undefined,
    });
  });
});

describe("helpers", () => {
  it("chunks tokens", () => {
    expect(chunkTokens([1, 2, 3, 4, 5], 2)).toEqual([
      [1, 2],
      [3, 4],
      [5],
    ]);
  });

  it("detects Expo push tokens", () => {
    expect(isExpoPushToken("ExponentPushToken[abc]")).toBe(true);
    expect(isExpoPushToken("ExpoPushToken[abc]")).toBe(true);
    expect(isExpoPushToken("apns-device-token")).toBe(false);
  });

  it("honors push_notification_prefs topics", () => {
    expect(prefsAllowCategory({ shift_reminders: false }, "shift_reminder")).toBe(false);
    expect(prefsAllowCategory({ shift_reminders: true }, "shift_reminder")).toBe(true);
    expect(prefsAllowCategory(null, "shift_reminder")).toBe(true);
  });

  it("builds Expo messages only for Expo tokens", () => {
    const msgs = buildExpoMessages(
      [
        { id: "1", user_id: USER, token: "ExponentPushToken[a]", platform: "ios" },
        { id: "2", user_id: USER, token: "raw-apns", platform: "ios" },
      ],
      { title: "T", body: "B", category: "cat", data: { x: "1" } },
    );
    expect(msgs).toEqual([
      {
        to: "ExponentPushToken[a]",
        title: "T",
        body: "B",
        data: { x: "1", category: "cat" },
        sound: "default",
      },
    ]);
  });

  it("collects DeviceNotRegistered tokens to deactivate", () => {
    const devices = [
      { id: "1", user_id: USER, token: "ExponentPushToken[dead]", platform: "ios" },
      { id: "2", user_id: USER, token: "ExponentPushToken[ok]", platform: "ios" },
    ];
    const dead = tokensToDeactivate(devices, [
      { status: "error", details: { error: "DeviceNotRegistered" } },
      { status: "ok", id: "ticket-1" },
    ]);
    expect(dead).toEqual(["1"]);
  });
});

describe("processPushMessage", () => {
  function stubFetch(handlers: Array<(url: string, init?: RequestInit) => Response | Promise<Response>>) {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    let i = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const handler = handlers[i] ?? handlers[handlers.length - 1];
      i += 1;
      return handler(url, init);
    });
    vi.stubGlobal("fetch", fetchMock);
    return { fetchMock, calls };
  }

  it("org-scopes userIds, posts to Expo, and logs after delivery", async () => {
    const { calls } = stubFetch([
      () =>
        new Response(JSON.stringify([{ id: USER, push_notification_prefs: { camp_announcements: true } }]), {
          status: 200,
        }),
      () =>
        new Response(JSON.stringify([{ id: "d1", user_id: USER, token: "ExponentPushToken[abc]", platform: "ios" }]), {
          status: 200,
        }),
      () => new Response(JSON.stringify({ data: [{ status: "ok", id: "t1" }] }), { status: 200 }),
      () => new Response(null, { status: 201 }),
    ]);

    await processPushMessage(
      { orgId: ORG, title: "Hi", body: "Body", category: "admin_broadcast", userIds: [USER] },
      { fetchImpl: fetch as typeof fetch },
    );

    expect(calls[0]?.url).toContain("/rest/v1/profiles?");
    expect(calls[0]?.url).toContain(`org_id=eq.${ORG}`);
    expect(calls.some((c) => c.url.startsWith("https://exp.host/--/api/v2/push/send"))).toBe(true);
    const logIdx = calls.findIndex((c) => c.url.includes("/rest/v1/notification_log"));
    const expoIdx = calls.findIndex((c) => c.url.includes("exp.host"));
    expect(logIdx).toBeGreaterThan(expoIdx);
    expect(JSON.parse(String(calls[logIdx]?.init?.body)).status).toBe("sent");
  });

  it("deactivates DeviceNotRegistered tokens", async () => {
    const { calls } = stubFetch([
      () => new Response(JSON.stringify([{ id: USER, push_notification_prefs: null }]), { status: 200 }),
      () =>
        new Response(
          JSON.stringify([{ id: "d1", user_id: USER, token: "ExponentPushToken[dead]", platform: "ios" }]),
          { status: 200 },
        ),
      () =>
        new Response(JSON.stringify({ data: [{ status: "error", details: { error: "DeviceNotRegistered" } }] }), {
          status: 200,
        }),
      () => new Response(null, { status: 204 }),
      () => new Response(null, { status: 201 }),
    ]);

    await processPushMessage(
      { orgId: ORG, title: "Hi", body: "Body", category: "test", userIds: [USER] },
      { fetchImpl: fetch as typeof fetch },
    );

    const patch = calls.find((c) => c.init?.method === "PATCH");
    expect(patch?.url).toContain("/rest/v1/device_tokens");
    expect(patch?.init?.body).toContain('"is_active":false');
  });

  it("logs when there are no Expo tokens", async () => {
    const { calls } = stubFetch([
      () => new Response(JSON.stringify([{ id: USER, push_notification_prefs: null }]), { status: 200 }),
      () =>
        new Response(JSON.stringify([{ id: "d1", user_id: USER, token: "apns-raw", platform: "ios" }]), {
          status: 200,
        }),
      () => new Response(null, { status: 201 }),
    ]);

    await processPushMessage(
      { orgId: ORG, title: "Hi", body: "Body", category: "test", userIds: [USER] },
      { fetchImpl: fetch as typeof fetch },
    );

    expect(calls.every((c) => !c.url.includes("exp.host"))).toBe(true);
    const log = calls.find((c) => c.url.includes("notification_log"));
    expect(JSON.parse(String(log?.init?.body)).error).toBe("no_expo_devices");
  });

  it("rethrows MessageRateExceeded when nothing was delivered", async () => {
    stubFetch([
      () => new Response(JSON.stringify([{ id: USER, push_notification_prefs: null }]), { status: 200 }),
      () =>
        new Response(JSON.stringify([{ id: "d1", user_id: USER, token: "ExponentPushToken[abc]", platform: "ios" }]), {
          status: 200,
        }),
      () =>
        new Response(JSON.stringify({ data: [{ status: "error", details: { error: "MessageRateExceeded" } }] }), {
          status: 200,
        }),
    ]);

    await expect(
      processPushMessage(
        { orgId: ORG, title: "Hi", body: "Body", category: "test", userIds: [USER] },
        { fetchImpl: fetch as typeof fetch },
      ),
    ).rejects.toThrow(/MessageRateExceeded/);
  });

  it("rejects userIds that do not belong to the org", async () => {
    stubFetch([() => new Response(JSON.stringify([]), { status: 200 })]);

    await expect(
      processPushMessage(
        { orgId: ORG, title: "Hi", body: "Body", category: "test", userIds: [USER] },
        { fetchImpl: fetch as typeof fetch },
      ),
    ).rejects.toThrow(/No profiles in org/);
  });
});
