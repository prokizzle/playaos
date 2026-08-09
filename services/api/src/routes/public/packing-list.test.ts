import { describe, expect, it, vi } from "vitest";

const getPackingTemplate = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    getPackingTemplate,
    SHELTER_TYPES: ["tent", "rv", "shiftpod", "car"],
  };
});

import { app } from "../../index";

describe("GET /api/public/packing-list", () => {
  it("serves the template table, not a compiled-in constant", async () => {
    getPackingTemplate.mockResolvedValue([
      { category: "Water", name: "Water", notes: "1.5 gal/person/day", slug: "water/water" },
    ]);
    const res = await app.request("/api/public/packing-list");
    expect(getPackingTemplate).toHaveBeenCalled();
    const body = (await res.json()) as { categories: Array<{ name: string }> };
    expect(body.categories[0].name).toBe("Water");
  });

  it("passes the shelter query param through", async () => {
    getPackingTemplate.mockResolvedValue([]);
    await app.request("/api/public/packing-list?shelter=shiftpod");
    expect(getPackingTemplate).toHaveBeenCalledWith("shiftpod");
  });

  it("ignores an invalid shelter param instead of erroring a public endpoint", async () => {
    getPackingTemplate.mockResolvedValue([]);
    await app.request("/api/public/packing-list?shelter=castle");
    expect(getPackingTemplate).toHaveBeenCalledWith(null);
  });
});
