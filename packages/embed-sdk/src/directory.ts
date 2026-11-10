import { ensureFreshToken } from "./auth";
import { EMBED_API_BASE } from "./config";

export interface DirectoryMember {
  id: string;
  displayName: string;
  photoUrl: string | null;
  homeCity: string | null;
  role: string;
  adminTitle: string | null;
  is747: boolean;
}

export interface DirectoryMemberDetail extends DirectoryMember {
  bio: string | null;
  /** null when the member hides socials or has none set. */
  socialMedia: Record<string, string> | null;
  arrivalDate: string | null;
  departureDate: string | null;
  yearsAttended: number[];
}

export class EmbedDirectoryError extends Error {
  constructor(
    public readonly status: number,
    /** The API's error `code` (e.g. `EVENT_REQUIRED`, `dues_required`), when the body had one. */
    public readonly code: string | null = null,
  ) {
    super(`directory request failed: ${status}`);
    this.name = "EmbedDirectoryError";
  }
}

/**
 * Which event (or camp year) the directory reads. With neither, the API uses the camp's configured
 * camp year; when that year has several published events it answers 409 `EVENT_REQUIRED`, and the
 * embedder must name one with `eventId`.
 */
export interface DirectoryScope {
  eventId?: string;
  year?: number;
}

export interface DirectoryQuery extends DirectoryScope {
  /** Case-insensitive substring match on the member's display name. */
  search?: string;
  /** Restrict to members attending the resolved event or camp year. */
  attending?: boolean;
}

/** True for the API's 409 `EVENT_REQUIRED`: the camp year has several events and none was named. */
export function isEventRequiredError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { status?: unknown }).status === 409 &&
    (err as { code?: unknown }).code === "EVENT_REQUIRED"
  );
}

function directoryParams(campKey: string, scope: DirectoryScope): URLSearchParams {
  // camp_key is also sent as a query param (not just the X-Camp-Key header) so the CORS
  // preflight — which never carries custom headers — can resolve the key's origin allowlist.
  const params = new URLSearchParams({ camp_key: campKey });
  const eventId = scope.eventId?.trim();
  if (eventId) params.set("eventId", eventId);
  if (scope.year !== undefined) params.set("year", String(scope.year));
  return params;
}

async function directoryFetch<T>(campKey: string, path: string, params: URLSearchParams): Promise<T> {
  const token = await ensureFreshToken(campKey);
  const res = await fetch(`${EMBED_API_BASE}${path}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}`, "X-Camp-Key": campKey },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { code?: unknown } | null;
    throw new EmbedDirectoryError(res.status, typeof body?.code === "string" ? body.code : null);
  }
  return (await res.json()) as T;
}

/** Fetch the popup-authenticated member's org directory, with optional name search,
 *  attending filter and event scope. Triggers the auth popup if needed. */
export async function getDirectory(campKey: string, query: DirectoryQuery = {}): Promise<DirectoryMember[]> {
  const params = directoryParams(campKey, query);
  const search = query.search?.trim();
  if (search) params.set("search", search);
  if (query.attending) params.set("attending", "true");
  return directoryFetch<DirectoryMember[]>(campKey, "/directory", params);
}

/** Fetch one directory member's detail (bio, arrival/departure in the scope, camp-year
 *  history, and socials when the member allows them). Triggers the auth popup if needed. */
export async function getMemberDetail(
  campKey: string,
  memberId: string,
  scope: DirectoryScope = {},
): Promise<DirectoryMemberDetail> {
  return directoryFetch<DirectoryMemberDetail>(
    campKey,
    `/directory/${encodeURIComponent(memberId)}`,
    directoryParams(campKey, scope),
  );
}
