import { DustjunkieHttpError, DustjunkieNetworkError, DustjunkieResponseError, DustjunkieTimeoutError } from "./errors";
import { type DustjunkieRenter, dustjunkieRentersResponseSchema } from "./schemas";

export const DUSTJUNKIE_BASE_URL = "https://dustjunkie.app/api/apps";
// Read-only, fetch-once (no retry); keep the timeout bounded so a slow vendor
// can't stall the request indefinitely. The bike catalog fetches the full public
// inventory to mirror DustJunkie's sold-out status, which can take longer than
// smaller reservation queries.
const REQUEST_TIMEOUT_MS = 10_000;
// Writes (function invocations) get a longer budget — they create a request on
// DustJunkie's side.
const FUNCTION_TIMEOUT_MS = 12_000;

/**
 * App identifier for a DustJunkie app. Public (exposed in the DustJunkie page
 * source), not a secret. It comes from the camp's integration config — there is
 * no default, so a camp without config can never fall through to another camp's
 * identity.
 */
export interface DustjunkieAppOptions {
  appId: string;
}

/** App + camp identifiers for camp-scoped DustJunkie reads. Both required; no defaults. */
export interface FetchDustjunkieOptions {
  appId: string;
  campId: string;
}

interface RequestMessages {
  status: (status: number) => string;
  nonJson: string;
  timeout: string;
  network: string;
}

/**
 * Fetch `url` and parse the body as JSON. Every failure becomes a typed
 * `DustjunkieError`: abort/timeout → `DustjunkieTimeoutError`, any other fetch
 * rejection → `DustjunkieNetworkError`, non-2xx → `DustjunkieHttpError`, and a
 * non-JSON body → `DustjunkieResponseError`.
 */
async function requestJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  messages: RequestMessages,
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const transportError = (err: unknown) =>
    controller.signal.aborted || (err instanceof Error && err.name === "AbortError")
      ? new DustjunkieTimeoutError(messages.timeout, { cause: err })
      : new DustjunkieNetworkError(messages.network, { cause: err });

  try {
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
    } catch (err) {
      throw transportError(err);
    }

    if (!response.ok) {
      throw new DustjunkieHttpError(messages.status(response.status), response.status);
    }

    // Defensive parse: a vendor error page (HTML/plain text) would make
    // response.json() throw an opaque SyntaxError. Read text and parse it
    // ourselves so the failure is a clear, catchable error.
    let text: string;
    try {
      text = await response.text();
    } catch (err) {
      throw transportError(err);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new DustjunkieResponseError(messages.nonJson);
    }
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * GET a DustJunkie entity collection. Read-only. Returns the raw parsed JSON
 * (callers zod-validate). Throws a `DustjunkieError` on network/HTTP/parse failure.
 */
export async function fetchDustjunkieEntity(
  entity: string,
  params: Record<string, string>,
  options: DustjunkieAppOptions,
): Promise<unknown> {
  const search = new URLSearchParams(params).toString();
  const url = `${DUSTJUNKIE_BASE_URL}/${encodeURIComponent(options.appId)}/entities/${entity}${search ? `?${search}` : ""}`;

  return requestJson(url, { headers: { accept: "application/json" } }, REQUEST_TIMEOUT_MS, {
    status: (status) => `DustJunkie API returned ${status}`,
    nonJson: "DustJunkie API returned a non-JSON response",
    timeout: `DustJunkie API timed out after ${REQUEST_TIMEOUT_MS}ms`,
    network: "DustJunkie API request failed",
  });
}

/**
 * POST a DustJunkie cloud function (`/functions/<name>`) with a JSON body and
 * return the raw parsed JSON. Mirrors the DustJunkie app's own function calls.
 * Throws a `DustjunkieError` on network/HTTP/parse failure.
 */
export async function postDustjunkieFunction(
  name: string,
  body: unknown,
  options: DustjunkieAppOptions,
): Promise<unknown> {
  const url = `${DUSTJUNKIE_BASE_URL}/${encodeURIComponent(options.appId)}/functions/${name}`;

  return requestJson(
    url,
    {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    FUNCTION_TIMEOUT_MS,
    {
      status: (status) => `DustJunkie function ${name} returned ${status}`,
      nonJson: `DustJunkie function ${name} returned a non-JSON response`,
      timeout: `DustJunkie function ${name} timed out after ${FUNCTION_TIMEOUT_MS}ms`,
      network: `DustJunkie function ${name} request failed`,
    },
  );
}

/** Fetch the camp's bike-rental reservations from DustJunkie. */
export async function fetchDustjunkieReservations(options: FetchDustjunkieOptions): Promise<DustjunkieRenter[]> {
  const raw = await fetchDustjunkieEntity(
    "Renter",
    { q: JSON.stringify({ camp_id: options.campId }) },
    { appId: options.appId },
  );
  // safeParse so vendor drift is a typed vendor failure (502), not an opaque
  // ZodError on the 500 path. No cause attached: the issues describe renter rows.
  const parsed = dustjunkieRentersResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DustjunkieResponseError("DustJunkie returned an unexpected Renter response");
  }
  return parsed.data;
}
