// Portal analytics stubs in @playa-os/portal-data. Re-exports `EVENTS` +
// the event-name type; `track()` is a no-op until the full analytics pipeline
// (Segment/Brevo/Resend destinations) lands. Call sites keep correct shape;
// telemetry does not flow until destinations are wired in.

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
