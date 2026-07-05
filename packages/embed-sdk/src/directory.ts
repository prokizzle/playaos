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
  const res = await fetch(`${EMBED_API_BASE}/directory`, {
    headers: { Authorization: `Bearer ${token}`, "X-Camp-Key": campKey },
  });
  if (!res.ok) throw new EmbedDirectoryError(res.status);
  return (await res.json()) as DirectoryMember[];
}
