import { SheetdbError, SheetdbSheetEmptyError, SheetdbSheetNotFoundError } from "./errors";

const SHEETDB_BASE_URL = "https://sheetdb.io/api/v1";

/** Default upper bound on a single SheetDB request. Beyond this, callers
 *  see a clear AbortError instead of a hanging server action. */
const SHEETDB_TIMEOUT_MS = 30_000;

export type SheetdbRow = Record<string, string | number | boolean | null>;

interface SheetDBClient {
  /** GET all rows, optionally from a specific tab */
  read<T = Record<string, string>>(sheet?: string): Promise<T[]>;
  /** POST new rows, optionally to a specific tab */
  create(rows: SheetdbRow[], sheet?: string): Promise<void>;
  /** DELETE all rows, optionally to a specific tab */
  clear(sheet?: string): Promise<void>;
  /** Idempotent sync: clear all rows then create new ones */
  sync(rows: SheetdbRow[], sheet?: string): Promise<void>;
}

/**
 * SheetDB signals a missing tab with a 404 whose body contains "Sheet not
 * found", and a header-less tab with a 400 whose body contains "Spreadsheet is
 * empty". We sniff those two substrings to raise typed errors, but never put the
 * raw body in the message — SheetDB errors can echo back the API key or rows.
 */
async function sheetdbFetch(
  apiId: string,
  path: string,
  options?: RequestInit & { sheet?: string },
): Promise<Response> {
  const url = `${SHEETDB_BASE_URL}/${apiId}${path}`;
  const sheet = options?.sheet ?? "default";

  // AbortController guard — a stalled SheetDB request would otherwise hang
  // the calling server action indefinitely (their API is rate-limited and
  // occasionally times out client-side without ever responding).
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SHEETDB_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      if (res.status === 404 && body.includes("Sheet not found")) {
        throw new SheetdbSheetNotFoundError(sheet);
      }
      if (res.status === 400 && body.includes("Spreadsheet is empty")) {
        throw new SheetdbSheetEmptyError(sheet);
      }
      throw new SheetdbError(`SheetDB API error (HTTP ${res.status})`);
    }

    return res;
  } catch (err) {
    // Typed failures raised above (missing/empty/HTTP) must pass through.
    if (err instanceof SheetdbError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new SheetdbError(`SheetDB API timeout after ${SHEETDB_TIMEOUT_MS}ms`);
    }
    // A raw fetch/Node error (DNS, connection reset, TLS) is still a vendor
    // failure: wrap it so callers can map every SheetDB failure to 502.
    throw new SheetdbError("SheetDB request failed", { cause: err });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Create a SheetDB client scoped to a specific API ID (one per Google Sheet).
 */
export function sheetdb(apiId: string): SheetDBClient {
  function sheetParam(sheet?: string): string {
    return sheet ? `?sheet=${encodeURIComponent(sheet)}` : "";
  }

  function opts(sheet: string | undefined, init?: RequestInit): RequestInit & { sheet?: string } {
    return { ...init, sheet };
  }

  return {
    async read<T = Record<string, string>>(sheet?: string): Promise<T[]> {
      const res = await sheetdbFetch(apiId, sheetParam(sheet), opts(sheet));
      return res.json();
    },

    async create(rows, sheet) {
      await sheetdbFetch(
        apiId,
        sheetParam(sheet),
        opts(sheet, { method: "POST", body: JSON.stringify({ data: rows }) }),
      );
    },

    async clear(sheet) {
      await sheetdbFetch(apiId, `/all${sheetParam(sheet)}`, opts(sheet, { method: "DELETE" }));
    },

    async sync(rows, sheet) {
      // Parity with Waffles: a tab that does not exist yet is not a failure on
      // the clear step — the create below provisions it. But if there is nothing
      // to write and the tab is missing, surface that instead of reporting a
      // successful no-op against a tab that isn't there.
      let missing: SheetdbSheetNotFoundError | null = null;
      try {
        await this.clear(sheet);
      } catch (err) {
        if (err instanceof SheetdbSheetNotFoundError) {
          missing = err;
        } else {
          throw err;
        }
      }

      if (rows.length > 0) {
        await this.create(rows, sheet);
      } else if (missing) {
        throw missing;
      }
    },
  };
}
