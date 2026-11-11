/**
 * Turns a raw server error string into text that is safe to show a user.
 *
 * The admin app validates with Design-by-Contract assertions whose messages are
 * formatted `Contract violation (<type>): <message>`. Some of those inner
 * messages are already good product copy ("Length is required for this shelter
 * type"); most are internal diagnostics that name UUIDs, DB columns, enum
 * members or state-machine graphs. An App Review tester was shown one of them
 * verbatim (Sentry WAFFLECAMP-MOBILE-2F).
 *
 * The policy here is default-deny: a message is shown only when it matches an
 * allowlist of known-good shapes. Everything else becomes the caller's
 * fallback. A denylist would fail open — the admin app has ~300 assertion sites
 * across 23 contract files and grows, so the next message someone writes would
 * leak by default.
 *
 * This module is pure. Logging the raw detail to Sentry is the caller's job
 * (see `lib/user-error.ts`) so nothing is silently swallowed.
 */

export type SanitizedSource = 'remap' | 'passthrough' | 'suppressed' | 'fallback';

export interface SanitizedMessage {
  /** Safe to render. */
  readonly text: string;
  /** How `text` was derived — useful in tests and when debugging. */
  readonly source: SanitizedSource;
  /** The original string, for logging only. Never render this. */
  readonly raw: string;
}

const CONTRACT_PREFIX_PATTERN =
  /^Contract violation \((precondition|postcondition|invariant)\):\s*/;

export const ACTIVE_BIKE_RESERVATION_PATTERN = /already have an active bike reservation/i;
export const EMAIL_TOO_LONG_PATTERN = /email address is too long/i;
/** A travel or attendance save with no event picked in a year with several events (playa-0i3qp.11.4.19). */
export const PICK_EVENT_TO_SAVE_PATTERN =
  /^Pick an event to save travel and attendance details\. Your other profile details can be saved now\.$/;

/**
 * Raw infrastructure errors rewritten into product copy. These are matched
 * loosely because the underlying text comes from Postgres/Supabase and varies.
 */
export const REMAP_RULES: readonly (readonly [RegExp, string])[] = [
  [ACTIVE_BIKE_RESERVATION_PATTERN, 'You already have an active bike reservation.'],
  [/row-level security/i, 'You don’t have permission to make this change.'],
  [/duplicate key/i, 'This entry already exists. Please use a different value.'],
  [
    /violates.*constraint/i,
    'Some of the information provided is invalid. Please check and try again.',
  ],
  [/JWT expired/i, 'Your session has expired. Please sign in again.'],
  [/refresh_token.*not found/i, 'Your session has expired. Please sign in again.'],
  [/rate limit/i, 'Too many attempts. Please wait a moment and try again.'],
  [/network/i, 'Network error. Please check your connection and try again.'],
  [/fetch failed/i, 'Network error. Please check your connection and try again.'],
  [EMAIL_TOO_LONG_PATTERN, 'Your email address is too long. Please use a shorter email.'],
];

/**
 * Server messages that are already correct user-facing copy and may be shown
 * verbatim. Mirrors the safe subset of
 * `waffles-admin-app/src/lib/contracts/shelters.ts` and friends.
 *
 * SAFETY INVARIANT — every rule must be anchored and may contain only literal
 * text and `\d+`. No `.`, `*`, `\w`, `[^...]` or other open wildcard, because a
 * wildcard would let an internal value (a UUID, a column name, an enum dump)
 * ride through the interpolation slot. `__tests__/lib/server-message.test.ts`
 * enforces this mechanically — do not relax it.
 */
export const PASSTHROUGH_RULES: readonly RegExp[] = [
  // Shelter dimensions
  /^(Length|Width|Height) is required for this shelter type$/,
  /^(Length|Width|Height) must be between \d+ and \d+ feet$/,
  // RV specifics
  /^RV amperage is required for RV\/trailer shelters$/,
  /^RV length must be between \d+ and \d+ feet$/,
  /^Invalid RV amperage: \d+\. Must be one of: \[\d+, \d+\]$/,
  // Shelter ownership and membership
  /^You already have a shelter registered for \d+$/,
  /^Only the shelter owner can perform this action$/,
  /^Shelter owners cannot leave their own shelter$/,
  /^You already have a pending join request for this shelter$/,
  /^You are already assigned to this shelter$/,
  /^Shelter description is required when type is "other"$/,
  // Capacity
  /^Shelter is at capacity \(\d+\/\d+\)$/,
  /^Cannot reduce capacity to \d+ when \d+ members are assigned$/,
  /^Max occupants must be at least \d+$/,
  /^Max occupants cannot exceed \d+$/,
  // Length limits
  /^Shelter name is too long \(max \d+ characters\)$/,
  /^Item name is too long \(max \d+ characters\)$/,
  /^Item name cannot be empty$/,
  // Event scope (client-raised; see lib/services/profile-requests.ts)
  PICK_EVENT_TO_SAVE_PATTERN,
];

function matchesPassthrough(message: string): boolean {
  return PASSTHROUGH_RULES.some((rule) => rule.test(message));
}

function findRemap(message: string): string | undefined {
  for (const [pattern, friendly] of REMAP_RULES) {
    if (pattern.test(message)) return friendly;
  }
  return undefined;
}

function result(text: string, source: SanitizedSource, raw: string): SanitizedMessage {
  return { text, source, raw };
}

/**
 * Reduce any thrown value to a message that is safe to render.
 *
 * Contract violations are handled structurally: only `precondition` messages
 * are ever eligible to be shown, because `postcondition` and `invariant`
 * failures are data-consistency alarms written for engineers. Even then the
 * inner message must match the allowlist.
 */
export function sanitizeServerMessage(error: unknown, fallback: string): SanitizedMessage {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const trimmed = raw.trim();

  if (!trimmed) return result(fallback, 'fallback', raw);

  const contractMatch = CONTRACT_PREFIX_PATTERN.exec(trimmed);
  if (contractMatch) {
    const [prefix, contractType] = contractMatch;
    const inner = trimmed.slice(prefix.length).trim();

    if (contractType !== 'precondition') return result(fallback, 'suppressed', raw);

    return matchesPassthrough(inner)
      ? result(inner, 'passthrough', raw)
      : result(fallback, 'suppressed', raw);
  }

  const remapped = findRemap(trimmed);
  if (remapped) return result(remapped, 'remap', raw);

  // Edge Functions may return the same good copy without the contract prefix.
  if (matchesPassthrough(trimmed)) return result(trimmed, 'passthrough', raw);

  return result(fallback, 'fallback', raw);
}
