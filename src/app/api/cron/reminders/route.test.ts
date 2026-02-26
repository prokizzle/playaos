import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

const mockSendPaymentReminders = vi.fn().mockResolvedValue({ sent: 1 });
const mockSendShiftReminders = vi.fn().mockResolvedValue({ sent: 2 });
const mockSendDocumentReminders = vi.fn().mockResolvedValue({ sent: 3 });
const mockSendOnboardingReminders = vi.fn().mockResolvedValue({ sent: 4 });

vi.mock("@/lib/email/send-reminders", () => ({
  sendPaymentReminders: (...args: unknown[]) => mockSendPaymentReminders(...args),
  sendShiftReminders: (...args: unknown[]) => mockSendShiftReminders(...args),
  sendDocumentReminders: (...args: unknown[]) => mockSendDocumentReminders(...args),
  sendOnboardingReminders: (...args: unknown[]) => mockSendOnboardingReminders(...args),
}));

const mockLogError = vi.fn();

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}));

const mockGetCronRemindersEnabled = vi.fn().mockResolvedValue(true);

vi.mock("@/lib/settings/cron-reminders", () => ({
  getCronRemindersEnabled: () => mockGetCronRemindersEnabled(),
}));

const { GET } = await import("./route");

function makeRequest(authHeader?: string): NextRequest {
  const headers = new Headers();
  if (authHeader) headers.set("authorization", authHeader);
  return new Request("http://localhost/api/cron/reminders", { headers }) as unknown as NextRequest;
}

describe("GET /api/cron/reminders", () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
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
    expect(mockSendShiftReminders).not.toHaveBeenCalled();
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

  it("returns 200 with skipped true when reminders are disabled", async () => {
    mockGetCronRemindersEnabled.mockResolvedValueOnce(false);

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      success: true,
      skipped: true,
      reason: "reminders_disabled",
      sent: { payments: 0, shifts: 0, documents: 0, onboarding: 0 },
    });
    expect(mockSendShiftReminders).not.toHaveBeenCalled();
  });

  it("runs reminder tasks and returns sent counts on success", async () => {
    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body).toEqual(
      expect.objectContaining({
        success: true,
        sent: expect.objectContaining({
          shifts: 2,
          documents: 3,
          onboarding: 4,
        }),
      }),
    );

    expect(mockSendShiftReminders).toHaveBeenCalledTimes(1);
    expect(mockSendDocumentReminders).toHaveBeenCalledTimes(1);
    expect(mockSendOnboardingReminders).toHaveBeenCalledTimes(1);
  });

  it("logs error and returns 500 when a reminder task throws", async () => {
    mockSendShiftReminders.mockRejectedValueOnce(new Error("Reminders failed"));

    const res = await GET(makeRequest("Bearer test-secret"));

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Reminders failed");
    expect(mockLogError).toHaveBeenCalledWith(expect.any(Error), {
      action: "cron:reminders",
    });
  });
});
