import { ensureFreshToken } from "./auth";
import { EMBED_API_BASE } from "./config";

export interface MyDuesStatus {
  paymentStatus: string | null;
  year: number | null;
  amountOwed: string | null;
  amountPaid: string | null;
  balance: string | null;
}

export class EmbedDuesError extends Error {
  constructor(public readonly status: number) {
    super(`dues status request failed: ${status}`);
    this.name = "EmbedDuesError";
  }
}

/** Fetch the popup-authenticated member's own dues status. Triggers the auth popup via
 *  ensureFreshToken if the session is missing/expiring. */
export async function getMyDuesStatus(campKey: string): Promise<MyDuesStatus> {
  const token = await ensureFreshToken(campKey);
  // camp_key as a query param (in addition to the X-Camp-Key header) so the CORS preflight
  // can resolve the key's origin allowlist — custom headers are absent on the OPTIONS preflight.
  const res = await fetch(`${EMBED_API_BASE}/dues/me?camp_key=${encodeURIComponent(campKey)}`, {
    headers: { Authorization: `Bearer ${token}`, "X-Camp-Key": campKey },
  });
  if (!res.ok) throw new EmbedDuesError(res.status);
  return (await res.json()) as MyDuesStatus;
}
