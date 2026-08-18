import { describe, expect, it } from "vitest";

import { GATEWAY_PROVIDER_OPTIONS, REASONING_HONORING_PROVIDERS, servingProviderFromMetadata } from "./gateway";

describe("GATEWAY_PROVIDER_OPTIONS", () => {
  it("prefers reasoning-honoring providers in official-first order", () => {
    expect(GATEWAY_PROVIDER_OPTIONS.gateway.order).toEqual(["anthropic", "vertex", "bedrock"]);
    expect(GATEWAY_PROVIDER_OPTIONS.gateway.order).toEqual([...REASONING_HONORING_PROVIDERS]);
  });
});

describe("servingProviderFromMetadata", () => {
  it("reads nested gateway.routing.finalProvider, not the top-level vendor key", () => {
    expect(
      servingProviderFromMetadata({
        anthropic: {},
        gateway: {
          routing: {
            originalModelId: "anthropic/claude-sonnet-4.6",
            resolvedProvider: "anthropic",
            finalProvider: "bedrock",
          },
        },
      }),
    ).toBe("bedrock");
  });

  it("falls back to resolvedProvider when finalProvider is missing", () => {
    expect(
      servingProviderFromMetadata({
        gateway: { routing: { resolvedProvider: "vertex" } },
      }),
    ).toBe("vertex");
  });

  it("does not treat the top-level vendor key as the serving provider", () => {
    expect(servingProviderFromMetadata({ anthropic: {}, gateway: { cost: "0.01" } })).toBeNull();
  });

  it("returns null for missing or non-object metadata", () => {
    expect(servingProviderFromMetadata(undefined)).toBeNull();
    expect(servingProviderFromMetadata(null)).toBeNull();
    expect(servingProviderFromMetadata("anthropic")).toBeNull();
  });
});
