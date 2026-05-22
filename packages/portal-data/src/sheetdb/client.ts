const SHEETDB_BASE_URL = "https://sheetdb.io/api/v1";

/** Default upper bound on a single SheetDB request. Beyond this, callers
 *  see a clear AbortError instead of a hanging server action. */
const SHEETDB_TIMEOUT_MS = 30_000;

interface SheetDBClient {
  /** GET all rows, optionally from a specific tab */
  read<T = Record<string, string>>(sheet?: string): Promise<T[]>;
  /** POST new rows, optionally to a specific tab */
  create(rows: Record<string, string | number | boolean | null>[], sheet?: string): Promise<void>;
  /** DELETE all rows, optionally from a specific tab */
  clear(sheet?: string): Promise<void>;
  /** Idempotent sync: clear all rows then create new ones */
  sync(rows: Record<string, string | number | boolean | null>[], sheet?: string): Promise<void>;
}

async function sheetdbFetch(apiId: string, path: string, options?: RequestInit): Promise<Response> {
  const url = `${SHEETDB_BASE_URL}/${apiId}${path}`;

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
      // Don't include the raw response body — SheetDB errors can echo back
      // API keys or row payloads.
      throw new Error(`SheetDB API error (HTTP ${res.status})`);
    }

    return res;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`SheetDB API timeout after ${SHEETDB_TIMEOUT_MS}ms`);
    }
    throw err;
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

  return {
    async read<T = Record<string, string>>(sheet?: string): Promise<T[]> {
      const res = await sheetdbFetch(apiId, sheetParam(sheet));
      return res.json();
    },

    async create(rows, sheet) {
      await sheetdbFetch(apiId, sheetParam(sheet), {
        method: "POST",
        body: JSON.stringify({ data: rows }),
      });
    },

    async clear(sheet) {
      await sheetdbFetch(apiId, `/all${sheetParam(sheet)}`, {
        method: "DELETE",
      });
    },

    async sync(rows, sheet) {
      await this.clear(sheet);
      if (rows.length > 0) {
        await this.create(rows, sheet);
      }
    },
  };
}
