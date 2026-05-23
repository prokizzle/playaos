// Apps/portal analytics shim. Re-exports `EVENTS` + the event-name type
// verbatim from the events constants vendor; `track()` is a no-op until
// T55 lands the full analytics pipeline (Segment/Brevo/Resend destinations)
// in a workspace package. Action-call sites in apps/portal stay correct
// shape-wise; telemetry just doesn't flow until the pkg is wired in.

export type { EventName } from "./events";
export { EVENTS, profileTraits } from "./events";

/** No-op fire-and-forget telemetry stub (apps/portal). */
export async function track(_userId: string, _event: string, _properties?: Record<string, unknown>): Promise<void> {
  // intentionally empty until @playa-os/portal-infra/analytics lands
}

/** No-op fire-and-forget telemetry stub (apps/portal). */
export const trackNoop = track;

/** No-op identify stub (apps/portal). */
export async function identify(_userId: string, _traits?: Record<string, unknown>): Promise<void> {
  // intentionally empty until @playa-os/portal-infra/analytics lands
}

/** No-op identify-from-DB stub (apps/portal). Sync void to match root signature. */
export function identifyFromDb(_userId: string): void {
  // intentionally empty until @playa-os/portal-infra/analytics lands
}

/** No-op async identify-from-DB stub (apps/portal). */
export async function identifyFromDbAsync(_userId: string): Promise<void> {
  // intentionally empty until @playa-os/portal-infra/analytics lands
}
