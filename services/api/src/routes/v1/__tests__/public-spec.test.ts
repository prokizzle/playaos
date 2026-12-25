/**
 * ADR-136: the OpenAPI spec and Swagger UI are public. They are registered
 * before the keyed domain routers, so a request without an API key gets 200,
 * while every other /api/v1 route still answers 401 without one. Being
 * anonymous, they are cached (spec built once per instance) and IP rate-limited.
 */

import { describe, expect, it, vi } from "vitest";

import { app } from "../../../index";
import { v1Router } from "../index";

const NO_KEY = { headers: { "x-real-ip": "192.0.2.136" } };

describe("public OpenAPI spec and docs (ADR-136)", () => {
  it("serves /api/v1/openapi.json without an Authorization header", async () => {
    const res = await app.request("/api/v1/openapi.json", NO_KEY);

    expect(res.status).toBe(200);
    const spec = (await res.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe("3.0.0");
    // Built after module load, so routers mounted after the spec route are
    // still listed.
    expect(Object.keys(spec.paths)).toEqual(expect.arrayContaining(["/org", "/members/me/payment-overview"]));
  });

  it("serves the Swagger UI at /api/v1/docs without an Authorization header", async () => {
    const res = await app.request("/api/v1/docs", NO_KEY);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain("/api/v1/openapi.json");
  });

  it("still requires a key on a neighbouring /api/v1 route", async () => {
    const res = await app.request("/api/v1/org", NO_KEY);

    expect(res.status).toBe(401);
  });

  it("does not exempt look-alike paths", async () => {
    for (const path of ["/api/v1/openapi.json/x", "/api/v1/docs/x", "/api/v1/openapi"]) {
      const res = await app.request(path, NO_KEY);
      expect(res.status, path).toBe(401);
    }
  });

  it("builds the spec at most once per instance and serves it with Cache-Control and an ETag", async () => {
    const build = vi.spyOn(v1Router, "getOpenAPIDocument");
    try {
      const first = await app.request("/api/v1/openapi.json", { headers: { "x-real-ip": "192.0.2.137" } });
      const builtAfterFirst = build.mock.calls.length;
      const second = await app.request("/api/v1/openapi.json", { headers: { "x-real-ip": "192.0.2.137" } });

      expect(builtAfterFirst).toBeLessThanOrEqual(1);
      expect(build).toHaveBeenCalledTimes(builtAfterFirst);
      expect(second.headers.get("cache-control")).toMatch(/^public, max-age=\d+$/);
      const etag = second.headers.get("etag");
      expect(etag).toMatch(/^".+"$/);
      expect(first.headers.get("etag")).toBe(etag);
      expect(await second.text()).toBe(await first.text());
    } finally {
      build.mockRestore();
    }
  });

  it("answers 304 with no body when If-None-Match matches the ETag", async () => {
    const ip = { "x-real-ip": "192.0.2.138" };
    const etag = (await app.request("/api/v1/openapi.json", { headers: ip })).headers.get("etag") ?? "";

    const res = await app.request("/api/v1/openapi.json", { headers: { ...ip, "if-none-match": etag } });

    expect(res.status).toBe(304);
    expect(await res.text()).toBe("");
  });

  it("rate-limits one IP across both public paths", async () => {
    const ip = { headers: { "x-real-ip": "192.0.2.139" } };
    const statuses: number[] = [];
    for (let i = 0; i < 60; i++) statuses.push((await app.request("/api/v1/docs", ip)).status);
    statuses.push((await app.request("/api/v1/openapi.json", ip)).status);

    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses[60]).toBe(429);
    // Another IP is unaffected.
    expect((await app.request("/api/v1/docs", NO_KEY)).status).toBe(200);
  });
});
