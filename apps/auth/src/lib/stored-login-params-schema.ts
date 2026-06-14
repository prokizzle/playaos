export interface StoredLoginParams {
  /** Camp slug for camp-scoped flows; `null` for the neutral platform-host flow. */
  slug: string | null;
  mode: "session" | "exchange";
  returnTo: string | null;
  state: string | null;
  codeChallenge: string | null;
  clientId: string | null;
}

function isStoredLoginParams(raw: unknown): raw is StoredLoginParams {
  if (raw === null || typeof raw !== "object") return false;
  const o = raw as Record<string, unknown>;
  if (o.slug !== null && (typeof o.slug !== "string" || !/^[a-z0-9-]+$/.test(o.slug))) return false;
  if (o.mode !== "session" && o.mode !== "exchange") return false;
  if (o.returnTo !== null && typeof o.returnTo !== "string") return false;
  if (o.state !== null && typeof o.state !== "string") return false;
  if (o.codeChallenge !== null && typeof o.codeChallenge !== "string") return false;
  if (o.clientId !== null && typeof o.clientId !== "string") return false;
  return !(o.mode === "exchange" && o.slug === null);
}

/** Parse stored handoff blob from sessionStorage (`null`/`""` ⇒ null). Invalid JSON/shape ⇒ null. */
export function parseStoredLoginParams(raw: string | null): StoredLoginParams | null {
  if (raw === null || raw === "") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isStoredLoginParams(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
