// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

const enable = vi.fn();
vi.mock("next/headers", () => ({ draftMode: vi.fn(async () => ({ enable })) }));

const { GET } = await import("./route");

// TOB-PLAYA-4: the route handed anyone a __prerender_bypass cookie, bypassing the ISR/CDN cache.
describe("GET /api/draft-mode/enable", () => {
  it("is disabled: 404, no draft mode, no bypass cookie", async () => {
    const res = await GET();
    expect(res.status).toBe(404);
    expect(enable).not.toHaveBeenCalled();
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
