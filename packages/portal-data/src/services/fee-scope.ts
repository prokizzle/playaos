/**
 * Where a fee is billed (ADR-132, playa-0i3qp.11.3.17): an event (`eventId` set; the row's `year`
 * is written NULL), or an annual camp year (`eventId` absent or null; `year` required). Never the
 * server clock. Structurally compatible with the admin shelter scope and `ShelterFeeScope`.
 */
export interface FeeScope {
  year: number | null;
  eventId?: string | null;
}

/** Stable code on a missing-fee-tier error. Match it with `isFeeTierNotFoundError`, not `instanceof`. */
export const FEE_TIER_NOT_FOUND = "fee_tier_not_found";

function describeFeeTier(tierName: string): string {
  if (tierName === "rv_50amp") return "RV 50 amp add-on";
  if (tierName === "rv_30amp") return "RV 30 amp add-on";
  if (tierName === "base_dues") return "base dues";
  return tierName;
}

/**
 * The admin-facing message for a missing fee tier. It names the tier to add and where: the event's
 * name ("this event" when it is unknown), or "the ${year} camp year".
 */
export function feeTierNotFoundMessage(input: {
  tierName: string;
  scope: FeeScope;
  eventName?: string | null;
}): string {
  const target = input.scope.eventId ? (input.eventName ?? "this event") : `the ${input.scope.year} camp year`;
  return `No active "${input.tierName}" fee tier (${describeFeeTier(input.tierName)}) is configured for ${target}. Add it in dues settings, then retry.`;
}

/** No active fee tier matches the fee type in the scope. */
export class FeeTierNotFoundError extends Error {
  readonly code = FEE_TIER_NOT_FOUND;

  constructor(
    readonly tierName: string,
    readonly scope: FeeScope,
    eventName?: string | null,
  ) {
    super(feeTierNotFoundMessage({ tierName, scope, eventName }));
    this.name = "FeeTierNotFoundError";
  }
}

/**
 * Keyed on `code`, not `instanceof`, so it holds when a test replaces the fee-calculator module with
 * a mock that does not carry the class.
 */
export function isFeeTierNotFoundError(error: unknown): error is FeeTierNotFoundError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === FEE_TIER_NOT_FOUND
  );
}

/**
 * legacy unscoped path: only api/member/shelter (.11.2.33 / .11.34) — do not add callers.
 *
 * The one place the fee writer and calculator still read the server clock: a call that passes no
 * `scope` bills the clock year's annual rows, exactly as before playa-0i3qp.11.3.17.
 */
export function legacyUnscopedClockYearScope(now: Date = new Date()): FeeScope {
  return { year: now.getFullYear(), eventId: null };
}
