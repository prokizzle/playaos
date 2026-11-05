const SAFE_ERROR_NAMES = new Set([
  "InvalidApiKeyError",
  "InsufficientScopeError",
  "MissingApiKeyError",
  "NotImplementedError",
  "ZodError",
  "BurningManApiError",
  // Event-scope outcomes (ADR-132): the message names only the caller's own event or year.
  "EventScopeError",
]);

const SAFE_MESSAGE_PREFIXES = [
  "Member not found",
  "Organization not found",
  "Application not found",
  "Resource not found",
  "Packing item not found",
  "Shift not found",
  "Shift is full",
  "Member is already signed up",
  "Failed to sign up for shift",
  "PLAYAOS_API_URL is not configured",
  "PLAYAOS_API_KEY is not configured",
  "Email send failed",
];

export function isSafeErrorMessage(err: Error): boolean {
  return SAFE_ERROR_NAMES.has(err.name) || SAFE_MESSAGE_PREFIXES.some((p) => err.message.startsWith(p));
}
