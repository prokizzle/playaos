import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";

import { requestId } from "./request-id.js";

function buildApp() {
  const app = new Hono();
  app.use("*", requestId());
  app.get("/", (c) => c.json({ id: c.get("requestId") }));
  return app;
}

describe("requestId middleware", () => {
  it("generates a UUID when no x-request-id header is supplied", async () => {
    const app = buildApp();
    const res = await app.request("/");

    const headerId = res.headers.get("x-request-id");
    const body = (await res.json()) as { id: string };

    expect(headerId).toBeTruthy();
    expect(headerId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(body.id).toBe(headerId);
  });

  it("echoes the incoming x-request-id header back on the response and into the context", async () => {
    const app = buildApp();
    const provided = "req_abc123";

    const res = await app.request("/", {
      headers: { "x-request-id": provided },
    });

    const body = (await res.json()) as { id: string };
    expect(res.headers.get("x-request-id")).toBe(provided);
    expect(body.id).toBe(provided);
  });

  it("falls back to crypto.randomUUID when the header is empty", async () => {
    const app = buildApp();

    // Force a deterministic uuid for this call only — verifies that an empty
    // header value is treated as "missing" and the middleware generates one
    // instead of trusting the empty string.
    const spy = vi.spyOn(globalThis.crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000000");

    try {
      const res = await app.request("/", { headers: { "x-request-id": "" } });
      expect(res.headers.get("x-request-id")).toBe("00000000-0000-4000-8000-000000000000");
    } finally {
      spy.mockRestore();
    }
  });
});
