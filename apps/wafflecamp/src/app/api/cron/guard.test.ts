import { afterEach, describe, expect, it, vi } from "vitest";

const flag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
const logs = vi.hoisted(() => ({ logInfo: vi.fn(), logError: vi.fn(), logWarning: vi.fn() }));

vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => flag.backend }));
vi.mock("@/lib/errors/logger", () => logs);

import { skipCronEmailsInPreview, skipCronForPlayaosBackend } from "./guard";

describe("skipCronEmailsInPreview", () => {
  const originalEnv = process.env.VERCEL_ENV;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = originalEnv;
    }
  });

  it("returns null in production (VERCEL_ENV=production)", async () => {
    process.env.VERCEL_ENV = "production";
    const result = skipCronEmailsInPreview("cron:test");
    expect(result).toBeNull();
  });

  it("returns null when VERCEL_ENV is not set", async () => {
    delete process.env.VERCEL_ENV;
    const result = skipCronEmailsInPreview("cron:test");
    expect(result).toBeNull();
  });

  it("returns a JSON response with skipped=true for preview env", async () => {
    process.env.VERCEL_ENV = "preview";
    const result = skipCronEmailsInPreview("cron:my-job");
    expect(result).not.toBeNull();
    const body = await result?.json();
    expect(body.success).toBe(true);
    expect(body.skipped).toBe(true);
    expect(body.reason).toBe("emails_disabled_in_preview");
    expect(body.action).toBe("cron:my-job");
  });

  it("returns a JSON response with skipped=true for development env", async () => {
    process.env.VERCEL_ENV = "development";
    const result = skipCronEmailsInPreview("cron:reminders");
    expect(result).not.toBeNull();
    const body = await result?.json();
    expect(body.reason).toBe("emails_disabled_in_development");
    expect(body.action).toBe("cron:reminders");
  });
});

describe("skipCronForPlayaosBackend", () => {
  afterEach(() => {
    flag.backend = "legacy";
    logs.logInfo.mockClear();
  });

  it("returns null and logs nothing under legacy", () => {
    flag.backend = "legacy";
    expect(skipCronForPlayaosBackend("cron:test")).toBeNull();
    expect(logs.logInfo).not.toHaveBeenCalled();
  });

  it("keeps the PlayaOS skip when the legacy freeze flag remains enabled", async () => {
    vi.stubEnv("LEGACY_WRITE_FREEZE", "true");
    flag.backend = "playaos";
    try {
      const result = skipCronForPlayaosBackend("cron:test");
      expect(result?.status).toBe(200);
      expect(await result?.json()).toMatchObject({ skipped: true, reason: "backend=playaos" });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("returns a 200 skip body and a structured log line under playaos", async () => {
    flag.backend = "playaos";
    const result = skipCronForPlayaosBackend("cron:my-job");
    expect(result).not.toBeNull();
    expect(result?.status).toBe(200);
    expect(await result?.json()).toEqual({
      success: true,
      skipped: true,
      reason: "backend=playaos",
      action: "cron:my-job",
    });
    expect(logs.logInfo).toHaveBeenCalledWith("Cron skipped: PlayaOS backend owns this job", {
      action: "cron:my-job",
      extra: { event: "cron_skipped", reason: "backend=playaos", backend: "playaos" },
    });
  });
});
