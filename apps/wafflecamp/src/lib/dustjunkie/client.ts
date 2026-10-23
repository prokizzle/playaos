import { type DustjunkieRenter, dustjunkieRentersResponseSchema } from "./schemas";

const BASE_URL = "https://dustjunkie.app/api/apps";
// Read-only, fetch-once (no retry); keep the timeout bounded so a slow vendor
// can't stall the admin page render indefinitely. The bike catalog fetches the
// full public inventory to mirror DustJunkie's sold-out status, which can take
// longer than smaller reservation queries.
const REQUEST_TIMEOUT_MS = 10_000;
// Writes (function invocations) get a longer budget — they create a checkout
// session on DustJunkie's side and aren't on the page's critical render path.
const FUNCTION_TIMEOUT_MS = 12_000;

// App + camp identifiers are public (exposed in the DustJunkie page source), not
// secrets. Default to the known Waffles & House camp; allow env override so the
// integration can be re-pointed without a code change.
const DEFAULT_APP_ID = "69b0a5d246ed8ac12a0fbc18";
const DEFAULT_CAMP_ID = "6a35f163b0ff7d28765d5c19";
// create-checkout has no camp_id field — DustJunkie resolves the camp from this
// name (its own booking page sends the camp's `camp_name`). Must match exactly
// so a new reservation associates with our camp and appears in reservations.
const DEFAULT_CAMP_NAME = "Waffles and House";

export const dustjunkieAppId = (): string => process.env.DUSTJUNKIE_APP_ID ?? DEFAULT_APP_ID;
export const dustjunkieCampId = (): string => process.env.DUSTJUNKIE_CAMP_ID ?? DEFAULT_CAMP_ID;
export const dustjunkieCampName = (): string => process.env.DUSTJUNKIE_CAMP_NAME ?? DEFAULT_CAMP_NAME;

export interface FetchDustjunkieOptions {
  appId?: string;
  campId?: string;
}

/**
 * GET a DustJunkie entity collection. Read-only. Returns the raw parsed JSON
 * (callers zod-validate). Throws on network/HTTP/parse failure — callers on the
 * admin page degrade gracefully rather than crash.
 */
export async function fetchDustjunkieEntity(
  entity: string,
  params: Record<string, string> = {},
  options: { appId?: string } = {},
): Promise<unknown> {
  const appId = options.appId ?? dustjunkieAppId();
  const search = new URLSearchParams(params).toString();
  const url = `${BASE_URL}/${appId}/entities/${entity}${search ? `?${search}` : ""}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`DustJunkie API returned ${response.status}`);
    }

    // Defensive parse: a vendor error page (HTML/plain text) would make
    // response.json() throw an opaque SyntaxError. Read text and parse it
    // ourselves so the failure is a clear, catchable error.
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("DustJunkie API returned a non-JSON response");
    }
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * POST a DustJunkie cloud function (`/functions/<name>`) with a JSON body and
 * return the raw parsed JSON. Mirrors the DustJunkie app's own function calls.
 * Throws on network/HTTP/parse failure so callers can surface a clear error.
 */
export async function postDustjunkieFunction(
  name: string,
  body: unknown,
  options: { appId?: string } = {},
): Promise<unknown> {
  const appId = options.appId ?? dustjunkieAppId();
  const url = `${BASE_URL}/${appId}/functions/${name}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FUNCTION_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`DustJunkie function ${name} returned ${response.status}`);
    }

    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`DustJunkie function ${name} returned a non-JSON response`);
    }
  } finally {
    clearTimeout(timeout);
  }
}

/** Fetch the camp's bike-rental reservations from DustJunkie. */
export async function fetchDustjunkieReservations(options: FetchDustjunkieOptions = {}): Promise<DustjunkieRenter[]> {
  const campId = options.campId ?? dustjunkieCampId();
  const raw = await fetchDustjunkieEntity(
    "Renter",
    { q: JSON.stringify({ camp_id: campId }) },
    { appId: options.appId },
  );
  return dustjunkieRentersResponseSchema.parse(raw);
}
