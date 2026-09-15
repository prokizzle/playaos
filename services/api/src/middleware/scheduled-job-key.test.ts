import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { scheduledJobKey } from "./scheduled-job-key";

const KEY = "k".repeat(40);

function buildApp() {
  const app = new Hono();
  app.use("*", scheduledJobKey());
  app.post("/", (c) => c.json({ ok: true }));
  return app;
}

function post(authorization?: string) {
  return buildApp().request("/", {
    method: "POST",
    headers: authorization === undefined ? {} : { authorization },
  });
}

describe("scheduledJobKey", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns 503 not_configured when SCHEDULED_JOBS_KEY is unset", async () => {
    vi.stubEnv("SCHEDULED_JOBS_KEY", undefined);

    const res = await post(`Bearer ${KEY}`);

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ error: "not_configured" });
  });

  it("returns 503 when SCHEDULED_JOBS_KEY is shorter than 32 characters, even for a matching bearer", async () => {
    const short = "s".repeat(31);
    vi.stubEnv("SCHEDULED_JOBS_KEY", short);

    const res = await post(`Bearer ${short}`);

    expect(res.status).toBe(503);
  });

  it("returns 401 when the Authorization header is missing", async () => {
    vi.stubEnv("SCHEDULED_JOBS_KEY", KEY);

    const res = await post();

    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "unauthorized" });
  });

  it.each([
    ["a wrong key of the same length", `Bearer ${"x".repeat(40)}`],
    ["a shorter key", "Bearer short"],
    ["a longer key", `Bearer ${KEY}extra`],
    ["a key with multibyte characters", `Bearer ${"é".repeat(40)}`],
    ["the right key with another scheme", `Basic ${KEY}`],
    ["the bare key without a scheme", KEY],
    ["an empty bearer", "Bearer "],
  ])("returns 401 without throwing for %s", async (_label, authorization) => {
    vi.stubEnv("SCHEDULED_JOBS_KEY", KEY);

    const res = await post(authorization);

    expect(res.status).toBe(401);
  });

  it("matches a configured key that has surrounding whitespace, as a pasted value can", async () => {
    vi.stubEnv("SCHEDULED_JOBS_KEY", ` ${KEY}\n`);

    const res = await post(`Bearer ${KEY}`);

    expect(res.status).toBe(200);
  });

  it("calls the next handler for the correct key", async () => {
    vi.stubEnv("SCHEDULED_JOBS_KEY", KEY);

    const res = await post(`Bearer ${KEY}`);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true });
  });
});
