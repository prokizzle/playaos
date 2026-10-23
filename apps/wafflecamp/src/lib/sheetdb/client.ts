const SHEETDB_BASE_URL = "https://sheetdb.io/api/v1";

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

export class SheetNotFoundError extends Error {
  constructor(sheet: string) {
    super(`Sheet not found: "${sheet}"`);
    this.name = "SheetNotFoundError";
  }
}

export class SheetEmptyError extends Error {
  constructor(sheet: string) {
    super(`Sheet is empty (no headers): "${sheet}"`);
    this.name = "SheetEmptyError";
  }
}

const sheetdbFetch = async (
  apiId: string,
  path: string,
  options?: RequestInit & { sheet?: string },
): Promise<Response> => {
  const url = `${SHEETDB_BASE_URL}/${apiId}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 404 && body.includes("Sheet not found")) {
      throw new SheetNotFoundError(options?.sheet ?? "default sheet");
    }
    if (res.status === 400 && body.includes("Spreadsheet is empty")) {
      throw new SheetEmptyError(options?.sheet ?? "default sheet");
    }
    throw new Error(`SheetDB API error (${res.status}): ${body}`);
  }

  return res;
};

/**
 * Create a SheetDB client scoped to a specific API ID (one per Google Sheet).
 */
export function sheetdb(apiId: string): SheetDBClient {
  function sheetParam(sheet?: string): string {
    return sheet ? `?sheet=${encodeURIComponent(sheet)}` : "";
  }

  return {
    async read<T = Record<string, string>>(sheet?: string): Promise<T[]> {
      const res = await sheetdbFetch(apiId, sheetParam(sheet), { sheet });
      return res.json();
    },

    async create(rows, sheet) {
      await sheetdbFetch(apiId, sheetParam(sheet), {
        method: "POST",
        body: JSON.stringify({ data: rows }),
        sheet,
      });
    },

    async clear(sheet) {
      await sheetdbFetch(apiId, `/all${sheetParam(sheet)}`, {
        method: "DELETE",
        sheet,
      });
    },

    async sync(rows, sheet) {
      let missingSheetError: SheetNotFoundError | null = null;
      try {
        await this.clear(sheet);
      } catch (err) {
        if (err instanceof SheetNotFoundError) {
          // Tab doesn't exist yet — nothing to clear. Proceed to create (if rows exist).
          missingSheetError = err;
        } else {
          throw err;
        }
      }
      if (rows.length > 0) {
        await this.create(rows, sheet);
      } else if (missingSheetError) {
        // Empty payload + missing tab = tab was never set up; surface the error.
        throw missingSheetError;
      }
    },
  };
}
