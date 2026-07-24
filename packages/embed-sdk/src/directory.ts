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

export interface DirectoryQuery {
  /** Case-insensitive substring match on the member's display name. */
  search?: string;
  /** Restrict to members attending the active camp year. */
  attending?: boolean;
}

/** Fetch the popup-authenticated member's org directory, with optional name search
 *  + attending-this-year filter. Triggers the auth popup if needed. */
export async function getDirectory(campKey: string, query: DirectoryQuery = {}): Promise<DirectoryMember[]> {
  const token = await ensureFreshToken(campKey);
  // camp_key is also sent as a query param (not just the X-Camp-Key header) so the CORS
  // preflight — which never carries custom headers — can resolve the key's origin allowlist.
  const params = new URLSearchParams({ camp_key: campKey });
  const search = query.search?.trim();
  if (search) params.set("search", search);
  if (query.attending) params.set("attending", "true");
  const res = await fetch(`${EMBED_API_BASE}/directory?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}`, "X-Camp-Key": campKey },
  });
  if (!res.ok) throw new EmbedDirectoryError(res.status);
  return (await res.json()) as DirectoryMember[];
}
