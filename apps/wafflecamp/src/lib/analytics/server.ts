/**
 * Server analytics identify and event tracking are intentionally disabled while
 * no destination is configured.
 */
export function identify(_userId: string, _traits: Record<string, unknown>) {
  return undefined;
}

export function track(_userId: string, _event: string, _properties?: Record<string, unknown>) {
  return undefined;
}

// biome-ignore lint/suspicious/noEmptyBlockStatements: intentional no-op for fire-and-forget pattern
export function trackNoop() {}
