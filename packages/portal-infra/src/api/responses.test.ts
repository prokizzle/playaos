import { describe, expect, it } from "vitest";

import { apiError, apiSuccess } from "./responses";

describe("API response helpers", () => {
  it("creates standard error responses", async () => {
    const response = apiError("Bad request", 400);
    await expect(response.json()).resolves.toEqual({ error: "Bad request" });
    expect(response.status).toBe(400);
  });

  it("creates standard success responses", async () => {
    const response = apiSuccess({ ok: true }, 201);
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(response.status).toBe(201);
  });
});
