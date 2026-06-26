import { describe, expect, it } from "vitest";

import { publicRouter } from "./index";

describe("public API surface", () => {
  it("serves /health anonymously (no auth)", async () => {
    const res = await publicRouter.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, service: "public" });
  });
});
