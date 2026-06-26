import { describe, expect, it } from "vitest";

import { publicPackingList } from "./packing-list";

describe("public packing list", () => {
  it("serves the canonical packing list anonymously", async () => {
    const res = await publicPackingList.request("/");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { categories: Array<{ name: string; items: unknown[] }> };
    expect(Array.isArray(body.categories)).toBe(true);
    expect(body.categories.length).toBeGreaterThan(0);
    expect(body.categories[0]).toHaveProperty("name");
    expect(body.categories[0]).toHaveProperty("items");
  });
});
