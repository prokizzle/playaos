import { ensureFreshToken } from "./auth";
import { EMBED_API_BASE } from "./config";

export interface DirectoryMember {
  displayName: string;
  photoUrl: string | null;
  homeCity: string | null;
  role: string;
  adminTitle: string | null;
  is747: boolean;
}

export class EmbedDirectoryError extends Error {
  constructor(public readonly status: number) {
    super(`directory request failed: ${status}`);
    this.name = "EmbedDirectoryError";
  }
}

/** Fetch the popup-authenticated member's org directory. Triggers the auth popup if needed. */
export async function getDirectory(campKey: string): Promise<DirectoryMember[]> {
  const token = await ensureFreshToken(campKey);
  // camp_key is also sent as a query param (not just the X-Camp-Key header) so the CORS
  // preflight — which never carries custom headers — can resolve the key's origin allowlist.
  const res = await fetch(`${EMBED_API_BASE}/directory?camp_key=${encodeURIComponent(campKey)}`, {
    headers: { Authorization: `Bearer ${token}`, "X-Camp-Key": campKey },
  });
  if (!res.ok) throw new EmbedDirectoryError(res.status);
  return (await res.json()) as DirectoryMember[];
}
