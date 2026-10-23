import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockLogError = vi.fn();
const mockLogWarning = vi.fn();
const mockGetSupabaseUrl = vi.fn();
const mockGetSupabasePublishableKey = vi.fn();
const mockGetSupabaseServiceRoleKey = vi.fn();

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
  logWarning: (...args: unknown[]) => mockLogWarning(...args),
}));

vi.mock("@/lib/supabase/env", () => ({
  getSupabaseUrl: () => mockGetSupabaseUrl(),
  getSupabasePublishableKey: () => mockGetSupabasePublishableKey(),
  getSupabaseServiceRoleKey: () => mockGetSupabaseServiceRoleKey(),
}));

import { broadcastNotification, getBroadcastRole, getLinkForCategory } from "./broadcast";

describe("getBroadcastRole", () => {
  it("returns explicit role when provided", () => {
    expect(getBroadcastRole("application_received", "admin")).toBe("admin");
    expect(getBroadcastRole("application_received", "member")).toBe("member");
  });

  it("returns 'admin' for admin-facing categories", () => {
    expect(getBroadcastRole("application_received")).toBe("admin");
    expect(getBroadcastRole("new_applicant_notification")).toBe("admin");
    expect(getBroadcastRole("member_logistics_notification")).toBe("admin");
    expect(getBroadcastRole("interviewer_assigned")).toBe("admin");
    expect(getBroadcastRole("interview_notification")).toBe("admin");
    expect(getBroadcastRole("interview_cancellation_notification")).toBe("admin");
    expect(getBroadcastRole("admin_broadcast")).toBe("admin");
    expect(getBroadcastRole("payment_confirmation")).toBe("admin");
  });

  it("returns null for member-facing categories (no broadcast)", () => {
    expect(getBroadcastRole("application_approved")).toBeNull();
    expect(getBroadcastRole("application_rejected")).toBeNull();
    expect(getBroadcastRole("interview_invite")).toBeNull();
    expect(getBroadcastRole("shift_reminder")).toBeNull();
    expect(getBroadcastRole("payment_reminder")).toBeNull();
  });

  it("returns null for unknown categories", () => {
    expect(getBroadcastRole("unknown_category")).toBeNull();
  });
});

describe("getLinkForCategory", () => {
  it("returns the correct link for known categories", () => {
    expect(getLinkForCategory("application_received")).toBe("/admin/applications");
    expect(getLinkForCategory("payment_confirmation")).toBe("/admin/payments");
    expect(getLinkForCategory("admin_broadcast")).toBe("/admin/dashboard");
  });

  it("returns undefined for unknown categories", () => {
    expect(getLinkForCategory("unknown")).toBeUndefined();
  });
});

describe("broadcastNotification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSupabaseUrl.mockReturnValue("https://supabase.test");
    mockGetSupabasePublishableKey.mockReturnValue("anon-key");
    mockGetSupabaseServiceRoleKey.mockReturnValue("service-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("posts realtime notification payload when env is configured", async () => {
    await broadcastNotification({
      role: "admin",
      title: "New applicant",
      body: "Taylor just applied",
      category: "application_received",
      link: "/admin/applications",
    });

    expect(fetch).toHaveBeenCalledWith(
      "https://supabase.test/realtime/v1/api/broadcast",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          apikey: "anon-key",
          Authorization: "Bearer service-key",
        }),
      }),
    );
  });

  it("returns early without fetch when required env vars are missing", async () => {
    mockGetSupabaseServiceRoleKey.mockReturnValue("");

    await broadcastNotification({
      role: "member",
      title: "Reminder",
      body: "Please complete onboarding",
      category: "onboarding_reminder",
    });

    expect(fetch).not.toHaveBeenCalled();
  });

  it("logs and swallows errors when fetch throws", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));

    await broadcastNotification({
      role: "admin",
      title: "Broadcast",
      body: "Something happened",
      category: "admin_broadcast",
    });

    expect(mockLogError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        action: "broadcastNotification",
        extra: { role: "admin", category: "admin_broadcast" },
      }),
    );
  });

  it("warns instead of erroring when the broadcast times out", async () => {
    vi.useFakeTimers();
    // Never settles on its own — it rejects only once the abort signal fires,
    // with whatever the runtime uses as the abort reason (a DOMException named
    // "AbortError"). That exercises the real timeout wiring, not a stand-in.
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject((init.signal as AbortSignal).reason));
          }),
      ),
    );

    const pending = broadcastNotification({
      role: "admin",
      title: "New applicant",
      body: "Taylor just applied",
      category: "application_received",
    });

    await vi.advanceTimersByTimeAsync(5000);
    await pending;

    expect(mockLogError).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith(
      "broadcastNotification timed out after 5000ms",
      expect.objectContaining({
        action: "broadcastNotification",
        extra: { role: "admin", category: "application_received" },
      }),
    );
  });

  it("treats an abort reason that does not extend Error as a timeout", async () => {
    // Guards the runtime portability gap: DOMException extends Error in Node,
    // but that isn't universal, so the check must not depend on it.
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue({ name: "AbortError", message: "aborted" }));

    await broadcastNotification({
      role: "admin",
      title: "New applicant",
      body: "Taylor just applied",
      category: "application_received",
    });

    expect(mockLogError).not.toHaveBeenCalled();
    expect(mockLogWarning).toHaveBeenCalledWith(
      "broadcastNotification timed out after 5000ms",
      expect.objectContaining({ action: "broadcastNotification" }),
    );
  });

  it("logs truncated response body when broadcast endpoint returns an error", async () => {
    const responseBody = `<html>${"gateway error ".repeat(30)}</html>`;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: vi.fn().mockResolvedValue(responseBody),
      }),
    );

    await broadcastNotification({
      role: "admin",
      title: "Broadcast",
      body: "Something happened",
      category: "admin_broadcast",
    });

    expect(mockLogError).toHaveBeenCalledWith(expect.objectContaining({ message: "broadcastNotification HTTP 401" }), {
      action: "broadcastNotification",
      extra: {
        role: "admin",
        category: "admin_broadcast",
        status: 401,
        body: responseBody.slice(0, 200),
      },
    });
  });
});
