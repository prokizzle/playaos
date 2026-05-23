/**
 * Analytics destination adapter interface.
 * Each destination (Segment, Resend, etc.) implements this to receive identify/track calls.
 */
export interface Destination {
  name: string;
  identify(userId: string, traits: Record<string, unknown>): void | Promise<void>;
  track?(userId: string, event: string, properties?: Record<string, unknown>): void | Promise<void>;
}
