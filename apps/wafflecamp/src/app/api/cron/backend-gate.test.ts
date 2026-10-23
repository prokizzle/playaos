import type { NextRequest } from "next/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Per-flag behaviour for every cron route. Each legacy dependency is replaced
 * by a spy that records the call and throws, so under `playaos` a route that
 * reached legacy code shows up in `legacyTouches`.
 */

const state = vi.hoisted(() => ({
  backend: "legacy" as "legacy" | "playaos",
  legacyTouches: [] as string[],
}));

function legacy(name: string) {
  return vi.fn(() => {
    state.legacyTouches.push(name);
    throw new Error(`legacy reached: ${name}`);
  });
}

vi.mock("@/lib/playaos/flag", () => ({
  globalBackend: () => state.backend,
  resolveBackend: () => state.backend,
}));

const logs = vi.hoisted(() => ({ logInfo: vi.fn(), logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("@/lib/errors/logger", () => logs);

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: legacy("createServiceClient") }));
vi.mock("@/lib/email/client", () => ({ sendEmail: legacy("sendEmail") }));
vi.mock("@/lib/email/send-kitchen-briefing", () => ({ sendKitchenBriefing: legacy("sendKitchenBriefing") }));
vi.mock("@/lib/email/send-reminders", () => ({
  sendAttendanceNudgeReminders: legacy("sendAttendanceNudgeReminders"),
  sendDocumentReminders: legacy("sendDocumentReminders"),
  sendLogisticsUndecidedReminders: legacy("sendLogisticsUndecidedReminders"),
  sendOnboardingReminders: legacy("sendOnboardingReminders"),
  sendPaymentReminders: legacy("sendPaymentReminders"),
  sendPhotoAvatarReminders: legacy("sendPhotoAvatarReminders"),
  sendPhotoFullsizeReminders: legacy("sendPhotoFullsizeReminders"),
}));
vi.mock("@/lib/settings/reminder-settings", () => ({ getReminderSettings: legacy("getReminderSettings") }));
vi.mock("@/lib/email/retry-executor", () => ({
  canRetry: legacy("canRetry"),
  executeRetry: legacy("executeRetry"),
}));
vi.mock("@/lib/email/retry-registry", () => ({ getRetryableTemplateIds: legacy("getRetryableTemplateIds") }));
vi.mock("@/lib/google/config", () => ({ refreshAccessToken: legacy("refreshAccessToken") }));
vi.mock("@/lib/givebutter/sync-catalog", () => ({ syncGivebutterCatalog: legacy("syncGivebutterCatalog") }));
vi.mock("@/lib/givebutter/sync-transactions", () => ({
  syncTransactionReconciliation: legacy("syncTransactionReconciliation"),
}));
vi.mock("@/lib/givebutter/sync-webhook-activities", () => ({
  syncFailedWebhookActivities: legacy("syncFailedWebhookActivities"),
}));

const CRON_DIR = join(process.cwd(), "src", "app", "api", "cron");
const cronRoutes = readdirSync(CRON_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && readdirSync(join(CRON_DIR, entry.name)).includes("route.ts"))
  .map((entry) => entry.name)
  .sort();

const SECRET = "test-cron-secret";

function makeRequest(name: string, authHeader?: string): NextRequest {
  const headers = new Headers();
  if (authHeader) headers.set("authorization", authHeader);
  return new Request(`http://localhost/api/cron/${name}`, { headers }) as unknown as NextRequest;
}

async function runCron(name: string, authHeader?: string): Promise<Response | Error> {
  const { GET } = (await import(`./${name}/route.ts`)) as { GET: (req: NextRequest) => Promise<Response> };
  try {
    return await GET(makeRequest(name, authHeader));
  } catch (error) {
    return error as Error;
  }
}

describe("cron routes under PLAYAOS_BACKEND", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    state.legacyTouches = [];
    logs.logInfo.mockClear();
    process.env.CRON_SECRET = SECRET;
    process.env.GIVEBUTTER_WEBHOOK_ID = "wh-test";
    delete process.env.VERCEL_ENV;
    delete process.env.LEGACY_WRITE_FREEZE;
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("covers all twelve crons", () => {
    expect(cronRoutes).toEqual([
      "application-audit",
      "draft-cleanup",
      "email-retry",
      "givebutter-catalog-sync",
      "givebutter-tier-drift-check",
      "givebutter-transaction-reconciliation",
      "givebutter-webhook-activities",
      "kitchen-briefing",
      "reminders",
      "stale-bookings",
      "token-expiry",
      "webhook-alerts",
    ]);
  });

  describe("playaos", () => {
    beforeEach(() => {
      state.backend = "playaos";
    });

    it.each(cronRoutes)("%s skips with 200 and touches nothing legacy", async (name) => {
      const res = await runCron(name, `Bearer ${SECRET}`);
      expect(res).toBeInstanceOf(Response);
      const response = res as Response;
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        skipped: true,
        reason: "backend=playaos",
        action: `cron:${name}`,
      });
      expect(state.legacyTouches).toEqual([]);
      expect(logs.logInfo).toHaveBeenCalledWith(
        expect.stringContaining("Cron skipped"),
        expect.objectContaining({
          action: `cron:${name}`,
          extra: expect.objectContaining({ event: "cron_skipped", reason: "backend=playaos" }),
        }),
      );
    });

    it.each(cronRoutes)("%s still rejects an unauthenticated caller with 401", async (name) => {
      const res = await runCron(name, "Bearer wrong");
      expect((res as Response).status).toBe(401);
      expect(state.legacyTouches).toEqual([]);
      expect(logs.logInfo).not.toHaveBeenCalledWith(expect.stringContaining("Cron skipped"), expect.anything());
    });
  });

  describe("frozen legacy", () => {
    beforeEach(() => {
      state.backend = "legacy";
      process.env.LEGACY_WRITE_FREEZE = "true";
    });

    it.each(cronRoutes)("%s rejects before touching legacy services", async (name) => {
      const res = (await runCron(name, `Bearer ${SECRET}`)) as Response;
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ success: false, code: "LEGACY_WRITE_FREEZE", action: `cron:${name}` });
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(res.headers.get("Retry-After")).toBe("3600");
      expect(state.legacyTouches).toEqual([]);
    });

    it.each(cronRoutes)("%s retains authentication while frozen", async (name) => {
      const res = (await runCron(name, "Bearer wrong")) as Response;
      expect(res.status).toBe(401);
      expect(state.legacyTouches).toEqual([]);
    });
  });

  describe("legacy", () => {
    beforeEach(() => {
      state.backend = "legacy";
    });

    it.each(cronRoutes)("%s proceeds past the gate into its legacy work", async (name) => {
      const res = await runCron(name, `Bearer ${SECRET}`);
      expect(state.legacyTouches.length).toBeGreaterThan(0);
      if (res instanceof Response) {
        const body = (await res.json()) as { reason?: string };
        expect(body.reason).not.toBe("backend=playaos");
      }
      expect(logs.logInfo).not.toHaveBeenCalledWith(expect.stringContaining("Cron skipped"), expect.anything());
    });
  });
});
