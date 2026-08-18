import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGenerateText } = vi.hoisted(() => ({
  mockGenerateText: vi.fn(),
}));

vi.mock("ai", () => ({
  gateway: (id: string) => id,
  generateText: mockGenerateText,
}));

import { GATEWAY_PROVIDER_OPTIONS, generateGatewayText, generateKitchenBriefing } from "./index";

describe("generateKitchenBriefing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGenerateText.mockResolvedValue({
      text: "prep onions",
      providerMetadata: {
        anthropic: {},
        gateway: { routing: { resolvedProvider: "vertex", finalProvider: "vertex" } },
      },
    });
  });

  it("sends reasoning-honoring gateway order and attributes the nested serving provider", async () => {
    const text = await generateKitchenBriefing({
      date: "2026-08-17",
      menuItems: [{ meal_type: "dinner", name: "Pasta", description: null }],
      headcount: {
        total_present: 10,
        vegans: 1,
        vegetarians: 2,
        gluten_free: 0,
        dairy_free: 0,
        nut_allergies: 0,
      },
    });

    expect(text).toBe("prep onions");
    expect(mockGenerateText).toHaveBeenCalledTimes(1);
    const args = mockGenerateText.mock.calls[0]?.[0] as {
      providerOptions: typeof GATEWAY_PROVIDER_OPTIONS;
      prompt: string;
    };
    expect(args.providerOptions).toEqual(GATEWAY_PROVIDER_OPTIONS);
    expect(args.providerOptions.gateway.order).toEqual(["anthropic", "vertex", "bedrock"]);
    expect(args.prompt).toContain("2026-08-17");
    expect(args.prompt).toContain("Pasta");
  });

  it("attributes the serving provider from nested gateway routing metadata", async () => {
    const result = await generateGatewayText({ system: "sys", prompt: "hi" });
    expect(result).toEqual({ text: "prep onions", servingProvider: "vertex" });
  });
});
