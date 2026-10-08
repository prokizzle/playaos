import { afterEach, describe, expect, it, vi } from "vitest";

import { app } from "../index";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("API service app wiring", () => {
  it("does not mount legacy Clerk webhooks", () => {
    const source = readFileSync(resolve(__dirname, "../index.ts"), "utf8");

    expect(source).not.toContain("webhooks/clerk");
    expect(source).not.toContain("/webhooks/clerk");
  });

  it("does not mount the retired PLA-328 member-status db webhook (PLA-1220)", () => {
    const source = readFileSync(resolve(__dirname, "../index.ts"), "utf8");

    expect(source).not.toContain("/api/webhooks/db");
    expect(source).not.toContain("webhookDb");
  });

  it("does not mount retired tRPC (PLA-1005)", () => {
    const source = readFileSync(resolve(__dirname, "../index.ts"), "utf8");

    expect(source).not.toContain("/trpc");
    expect(source).not.toContain("trpcServer");
  });

  describe("scheduled jobs route (PLA-1185)", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("mounts /api/internal/jobs at the root, outside /api/v1", () => {
      const source = readFileSync(resolve(__dirname, "../index.ts"), "utf8");
      const v1Source = readFileSync(resolve(__dirname, "../routes/v1/index.ts"), "utf8");

      expect(source).toContain('app.route("/api/internal/jobs", internalJobs);');
      expect(v1Source).not.toContain("internal");
    });

    it("fails closed with 503 when SCHEDULED_JOBS_KEY is unset", async () => {
      vi.stubEnv("SCHEDULED_JOBS_KEY", undefined);

      const response = await app.request("/api/internal/jobs/ping", { method: "POST" });

      expect(response.status).toBe(503);
    });

    it("rejects an unauthenticated POST when the key is configured", async () => {
      vi.stubEnv("SCHEDULED_JOBS_KEY", "k".repeat(40));

      const response = await app.request("/api/internal/jobs/ping", { method: "POST" });

      expect(response.status).toBe(401);
    });

    it("registers the job handler only at /api/internal/jobs, never under /api/v1", () => {
      // The route table, not a request. A bodiless request to /api/v1/internal/jobs is rejected either
      // way: 404 when the route is not mounted there, 400 invalid_body when it is.
      const jobRoutes = app.routes.filter((route) => /\/jobs(\/|$)/.test(route.path));

      expect(jobRoutes.map((route) => `${route.method} ${route.path}`)).toContain("POST /api/internal/jobs/:job");
      expect(jobRoutes.filter((route) => !route.path.startsWith("/api/internal/jobs"))).toEqual([]);
    });
  });

  it("allows supported signature JSON sizes through to authentication only on the signing route", async () => {
    const body = JSON.stringify({ signature: { dataUrl: `data:image/png;base64,${"x".repeat(400 * 1024)}` } });
    const response = await app.request("/api/v1/members/documents/00000000-0000-4000-8000-000000000000/sign", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    expect(response.status).toBe(401);
    const other = await app.request("/api/v1/org", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    expect(other.status).toBe(413);
  });

  it("rejects oversized request bodies before route handling", async () => {
    const body = "x".repeat(10 * 1024 * 1024);

    const response = await app.request("/api/v1/org", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      error: "Payload too large",
      code: "PAYLOAD_TOO_LARGE",
    });
  });
});
