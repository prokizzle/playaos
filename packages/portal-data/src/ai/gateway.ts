/**
 * First-party Claude hosts that honor reasoning/thinking tokens.
 * Official Anthropic first; Vertex and Bedrock still speak Claude thinking
 * but third-party gateway hosts often drop it.
 */
export const REASONING_HONORING_PROVIDERS = ["anthropic", "vertex", "bedrock"] as const;

export const GATEWAY_PROVIDER_OPTIONS = {
  gateway: {
    order: [...REASONING_HONORING_PROVIDERS],
  },
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

/**
 * Serving provider is nested under `gateway.routing` (resolvedProvider /
 * finalProvider). Top-level keys are the model vendor (often `anthropic`)
 * even when Bedrock or Vertex actually served the request.
 */
export function servingProviderFromMetadata(metadata: unknown): string | null {
  const routing = asRecord(asRecord(asRecord(metadata)?.gateway)?.routing);
  if (!routing) return null;

  if (typeof routing.finalProvider === "string" && routing.finalProvider.length > 0) {
    return routing.finalProvider;
  }
  if (typeof routing.resolvedProvider === "string" && routing.resolvedProvider.length > 0) {
    return routing.resolvedProvider;
  }
  return null;
}
