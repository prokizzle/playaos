import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockLogError,
  mockLogInfo,
  mockLogWarning,
  mockGetSupabaseProjectUrl,
  mockGetSupabaseEdgeFunctionKey,
  mockCreateServiceClient,
  mockBroadcastNotification,
  mockGetBroadcastRole,
  mockGetLinkForCategory,
  mockGetExpoPushFunctionUrl,
} = vi.hoisted(() => ({
  mockLogError: vi.fn(),
  mockLogInfo: vi.fn(),
  mockLogWarning: vi.fn(),
  mockGetSupabaseProjectUrl: vi.fn(),
  mockGetSupabaseEdgeFunctionKey: vi.fn(),
  mockCreateServiceClient: vi.fn(),
  mockBroadcastNotification: vi.fn(),
  mockGetBroadcastRole: vi.fn(),
  mockGetLinkForCategory: vi.fn(),
  mockGetExpoPushFunctionUrl: vi.fn(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logInfo: (...args: unknown[]) => mockLogInfo(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

vi.mock("@/lib/supabase/env", () => ({
  getSupabaseProjectUrl: () => mockGetSupabaseProjectUrl(),
  getSupabaseEdgeFunctionKey: () => mockGetSupabaseEdgeFunctionKey(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => mockCreateServiceClient(),
}));

vi.mock("./broadcast", () => ({
  broadcastNotification: (...args: unknown[]) => mockBroadcastNotification(...args),
  getBroadcastRole: (...args: unknown[]) => mockGetBroadcastRole(...args),
  getLinkForCategory: (...args: unknown[]) => mockGetLinkForCategory(...args),
}));

vi.mock("./functions", () => ({
  getExpoPushFunctionUrl: (...args: unknown[]) => mockGetExpoPushFunctionUrl(...args),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

import { pushNoop, sendPush } from "./push";

describe("pushNoop", () => {
  it("is an intentional no-op", () => {
    expect(pushNoop()).toBeUndefined();
  });
});

describe("sendPush", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSupabaseProjectUrl.mockReturnValue("https://proj.supabase.co");
    mockGetSupabaseEdgeFunctionKey.mockReturnValue("service-key");
    mockGetExpoPushFunctionUrl.mockReturnValue("https://proj.supabase.co/functions/v1/send-expo-notification");
    mockGetBroadcastRole.mockReturnValue("admin");
    mockGetLinkForCategory.mockReturnValue("/admin/dashboard");
    mockBroadcastNotification.mockResolvedValue(undefined);

    mockCreateServiceClient.mockReturnValue({
      from: vi.fn().mockReturnValue({
        insert: vi.fn().mockResolvedValue({ error: null }),
      }),
    });
  });

  it("skips when required env vars are missing", async () => {
    mockGetSupabaseProjectUrl.mockReturnValue("");

    await sendPush({
      title: "Hello",
      body: "World",
      category: "admin_broadcast",
    });

    expect(mockLogInfo).toHaveBeenCalledWith("Push skipped: missing Supabase env vars", {
      action: "sendPush",
      extra: { category: "admin_broadcast" },
    });
  });

  it("sends push, logs sent status, and broadcasts in-app", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }));

    await sendPush({
      userIds: ["u-1"],
      title: "Member Update",
      body: "Profile changed",
      category: "member_logistics_notification",
    });

    expect(fetchMock).toHaveBeenCalled();
    expect(mockBroadcastNotification).toHaveBeenCalledWith({
      role: "admin",
      title: "Member Update",
      body: "Profile changed",
      category: "member_logistics_notification",
      link: "/admin/dashboard",
    });

    fetchMock.mockRestore();
  });

  it("logs warning on transient failures", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("gateway down", { status: 503 }));

    await sendPush({
      userIds: ["u-2"],
      role: "admin",
      title: "Title",
      body: "Body",
      category: "admin_broadcast",
    });

    expect(mockLogWarning).toHaveBeenCalledWith(expect.stringContaining("HTTP 503"), {
      action: "sendPush",
      extra: { category: "admin_broadcast", userIds: ["u-2"], role: "admin", httpStatus: 503 },
    });

    fetchMock.mockRestore();
  });

  it("logs error on non-transient failures", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "bad request" }), { status: 400 }));

    await sendPush({
      userIds: ["u-3"],
      title: "Title",
      body: "Body",
      category: "admin_broadcast",
    });

    expect(mockLogError).toHaveBeenCalledWith(expect.any(Error), {
      action: "sendPush",
      extra: { category: "admin_broadcast", userIds: ["u-3"], role: undefined, httpStatus: 400 },
    });

    fetchMock.mockRestore();
  });

  it("handles fetch exceptions and still attempts failure logging", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network down"));

    const sending = sendPush({
      userIds: ["u-4"],
      title: "Title",
      body: "Body",
      category: "admin_broadcast",
    });
    await vi.runAllTimersAsync();
    await sending;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(mockLogError).toHaveBeenCalledWith(expect.any(Error), {
      action: "sendPush",
      extra: { category: "admin_broadcast", userIds: ["u-4"], role: undefined },
    });

    fetchMock.mockRestore();
  });
});

describe("sendPush under PLAYAOS_BACKEND=playaos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backendFlag.backend = "playaos";
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
  });

  it("skips the edge function, notification_log and broadcast, and logs a skip line", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");

    await sendPush({ userIds: ["u-1", "u-2"], role: "admin", title: "T", body: "B", category: "admin_broadcast" });

    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRestore();
    expect(mockCreateServiceClient).not.toHaveBeenCalled();
    expect(mockBroadcastNotification).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith(expect.stringContaining("PLAYAOS_BACKEND=playaos"), {
      action: "sendPush.skipped.playaosBackend",
      extra: { category: "admin_broadcast", role: "admin", recipientCount: 2 },
    });
  });
});
