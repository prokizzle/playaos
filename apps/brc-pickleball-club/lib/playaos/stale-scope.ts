/**
 * A page's rendered scope that no longer resolves (playa-0i3qp.11.109). Client-safe: the onboarding
 * reload crosses a Server Action boundary, where Next.js redacts thrown messages in production, so
 * the expected stale case travels as a result and the client turns it into the reload instruction.
 */
export const STALE_SCOPE_MESSAGE = "This page is out of date. Reload and try again.";

/** The rendered scope no longer resolves for this member: the page must reload before writing. */
export class StaleScopeError extends Error {
  constructor() {
    super(STALE_SCOPE_MESSAGE);
    this.name = "StaleScopeError";
  }
}

export type ScopedRead<T> = { ok: true; data: T } | { ok: false; reason: "stale_scope" };

/** Client side of a `ScopedRead`: a stale scope rejects with the reload instruction, unredacted. */
export function unwrapScopedRead<T>(result: ScopedRead<T>): T {
  if (result.ok) return result.data;
  throw new Error(STALE_SCOPE_MESSAGE);
}
