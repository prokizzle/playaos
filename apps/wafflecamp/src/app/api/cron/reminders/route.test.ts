import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockSendPayment = vi.fn().mockResolvedValue({ sent: 1 });
const mockSendOnboarding = vi.fn().mockResolvedValue({ sent: 2 });
const mockSendDocuments = vi.fn().mockResolvedValue({ sent: 3 });
const mockSendLogistics = vi.fn().mockResolvedValue({ sent: 4 });
const mockSendPhotoAvatar = vi.fn().mockResolvedValue({ sent: 5 });
const mockSendPhotoFullsize = vi.fn().mockResolvedValue({ sent: 6 });
const mockSendAttendanceNudge = vi.fn().mockResolvedValue({ sent: 7 });

vi.mock("@/lib/email/send-reminders", () => ({
  sendPaymentReminders: (...args: unknown[]) => mockSendPayment(...args),
  sendOnboardingReminders: (...args: unknown[]) => mockSendOnboarding(...args),
  sendDocumentReminders: (...args: unknown[]) => mockSendDocuments(...args),
  sendLogisticsUndecidedReminders: (...args: unknown[]) => mockSendLogistics(...args),
  sendPhotoAvatarReminders: (...args: unknown[]) => mockSendPhotoAvatar(...args),
  sendPhotoFullsizeReminders: (...args: unknown[]) => mockSendPhotoFullsize(...args),
  sendAttendanceNudgeReminders: (...args: unknown[]) => mockSendAttendanceNudge(...args),
}));

const mockLogError = vi.fn();

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}));

const mockGetReminderSettings = vi.fn();

vi.mock("@/lib/settings/reminder-settings", () => ({
  getReminderSettings: () => mockGetReminderSettings(),
}));

const { GET } = await import("./route");

function makeRequest(authHeader?: string): NextRequest {
  const headers = new Headers();
  if (authHeader) headers.set("authorization", authHeader);
  return new Request("http://localhost/api/cron/reminders", { headers }) as unknown as NextRequest;
}

const defaultEnabled = new Set([
  "payment",
  "onboarding",
  "documents",
  "logistics_undecided",
  "photo_avatar",
  "photo_fullsize",
  "attendance_nudge",
]);

describe("GET /api/cron/reminders", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetReminderSettings.mockResolvedValue(defaultEnabled);
    mockSendPayment.mockResolvedValue({ sent: 1 });
    mockSendOnboarding.mockResolvedValue({ sent: 2 });
    mockSendDocuments.mockResolvedValue({ sent: 3 });
    mockSendLogistics.mockResolvedValue({ sent: 4 });
    mockSendPhotoAvatar.mockResolvedValue({ sent: 5 });
    mockSendPhotoFullsize.mockResolvedValue({ sent: 6 });
    mockSendAttendanceNudge.mockResolvedValue({ sent: 7 });
    process.env = { ...ORIGINAL_ENV, CRON_SECRET: "test-secret", VERCEL_ENV: "production" };
  });

  it("skips in preview environment", async () => {
    process.env.VERCEL_ENV = "preview";

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      success: true,
      skipped: true,
      reason: "emails_disabled_in_preview",
      action: "cron:reminders",
    });
    expect(mockSendPayment).not.toHaveBeenCalled();
  });

  it("returns 500 when CRON_SECRET is missing", async () => {
    process.env.CRON_SECRET = "";

    const res = await GET(makeRequest("Bearer anything"));

    expect(res.status).toBe(500);
    expect(mockLogError).toHaveBeenCalledWith(
      "CRON_SECRET not configured",
      expect.objectContaining({ action: "cron:reminders" }),
    );
  });

  it("returns 401 when authorization header is wrong", async () => {
    const res = await GET(makeRequest("Bearer wrong"));

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 200 with skipped true when no reminders are enabled", async () => {
    mockGetReminderSettings.mockResolvedValue(new Set());

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      success: true,
      skipped: true,
      reason: "reminders_disabled",
      sent: {
        payments: 0,
        onboarding: 0,
        documents: 0,
        logistics_undecided: 0,
        photo_avatar: 0,
        photo_fullsize: 0,
        attendance_nudge: 0,
      },
    });
    expect(mockSendPayment).not.toHaveBeenCalled();
  });

  it("runs reminder tasks and returns sent counts on success", async () => {
    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body).toEqual(
      expect.objectContaining({
        success: true,
        sent: expect.objectContaining({
          onboarding: 2,
          documents: 3,
          logistics_undecided: 4,
          photo_avatar: 5,
          photo_fullsize: 6,
          attendance_nudge: 7,
        }),
      }),
    );

    expect(mockSendOnboarding).toHaveBeenCalledTimes(1);
    expect(mockSendDocuments).toHaveBeenCalledTimes(1);
    expect(mockSendLogistics).toHaveBeenCalledTimes(1);
    expect(mockSendPhotoAvatar).toHaveBeenCalledTimes(1);
    expect(mockSendPhotoFullsize).toHaveBeenCalledTimes(1);
    expect(mockSendAttendanceNudge).toHaveBeenCalledTimes(1);
  });

  it("sends only enabled reminder types", async () => {
    mockGetReminderSettings.mockResolvedValue(new Set(["onboarding", "documents"]));
    mockSendOnboarding.mockResolvedValue({ sent: 3 });
    mockSendDocuments.mockResolvedValue({ sent: 1 });

    const res = await GET(makeRequest("Bearer test-secret"));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.sent.onboarding).toBe(3);
    expect(json.sent.documents).toBe(1);
    expect(json.sent.payments).toBe(0);
    expect(mockSendPayment).not.toHaveBeenCalled();
    expect(mockSendLogistics).not.toHaveBeenCalled();
  });

  it("skips all when no types are enabled", async () => {
    mockGetReminderSettings.mockResolvedValue(new Set());
    const res = await GET(makeRequest("Bearer test-secret"));
    const json = await res.json();
    expect(json.skipped).toBe(true);
    expect(json.reason).toBe("reminders_disabled");
  });

  it("logs error and records partial failure when one reminder task throws", async () => {
    mockSendOnboarding.mockRejectedValue(new Error("Reminders failed"));

    const res = await GET(makeRequest("Bearer test-secret"));

    // allSettled: other reminders still run; response reports failures array
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.failures).toEqual(expect.arrayContaining([{ type: "onboarding", error: "Reminders failed" }]));
    expect(mockLogError).toHaveBeenCalledWith(expect.any(Error), {
      action: "cron:reminders",
      extra: { reminderType: "onboarding" },
    });
  });

  it("calls sendPaymentReminders whenever payment toggle is enabled (any weekday)", async () => {
    // Thursday cron — confirm payment runs regardless of day-of-week (no Sunday gate)
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-30T09:00:00Z")); // Thursday

    try {
      const res = await GET(makeRequest("Bearer test-secret"));
      expect(res.status).toBe(200);
      expect(mockSendPayment).toHaveBeenCalledTimes(1);
      expect(mockSendOnboarding).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stringifies non-Error rejections in failures payload", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: intentional non-Error throw for branch coverage
    mockSendOnboarding.mockRejectedValue("plain string error" as any);

    const res = await GET(makeRequest("Bearer test-secret"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(false);
    expect(body.failures).toEqual(expect.arrayContaining([{ type: "onboarding", error: "plain string error" }]));
  });
});
