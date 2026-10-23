// lib/sheetdb/read.ts
// Server-only GET of SheetDB rows. Two readers:
//   - listSheetdbRows() → all rows (append order, later wins on dupe email)
//   - sheetdbRowsByEmail() → Map<email, row> for the triage enrichment join
//
// Camp-specific applicant fields (playa_name, burns, pickleball_level,
// housing, bike_interest, contribution, notes) live ONLY in SheetDB until
// BRC-16 retires it. Triage joins these onto PlayaOS Application rows by email.
//
// Auth scheme matches the existing write path in lib/sheetdb.ts:
//   - URL from SHEETDB_URL
//   - Optional Bearer token from SHEETDB_TOKEN

import "server-only";

export type SheetdbRow = {
  submitted_at: string;
  name: string;
  playa_name: string;
  email: string;
  phone: string;
  city: string;
  burns: string;
  pickleball_level: string;
  housing: string;
  bike_interest: string;
  contribution: string;
  notes: string;
};

type RawRow = Partial<Record<keyof SheetdbRow, string | number | null | undefined>>;

function toSheetdbRow(raw: RawRow): SheetdbRow {
  return {
    submitted_at: String(raw.submitted_at ?? ""),
    name: String(raw.name ?? ""),
    playa_name: String(raw.playa_name ?? ""),
    email: String(raw.email ?? "").toLowerCase(),
    phone: String(raw.phone ?? ""),
    city: String(raw.city ?? ""),
    burns: String(raw.burns ?? ""),
    pickleball_level: String(raw.pickleball_level ?? ""),
    housing: String(raw.housing ?? ""),
    bike_interest: String(raw.bike_interest ?? ""),
    contribution: String(raw.contribution ?? ""),
    notes: String(raw.notes ?? ""),
  };
}

export async function listSheetdbRows(opts?: {
  signal?: AbortSignal;
}): Promise<SheetdbRow[]> {
  const url = process.env.SHEETDB_URL;
  const token = process.env.SHEETDB_TOKEN;
  if (!url) throw new Error("listSheetdbRows: SHEETDB_URL not set");

  const headers: Record<string, string> = { accept: "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;

  // SheetDB GET <url> returns the whole sheet as an array of objects.
  // Some configurations envelope the array as { data: [...] }; handle both.
  const res = await fetch(url, {
    method: "GET",
    headers,
    cache: "no-store",
    signal: opts?.signal,
  });
  if (!res.ok) {
    throw new Error(`listSheetdbRows: ${res.status} ${res.statusText}`);
  }
  const body = (await res.json()) as RawRow[] | { data?: RawRow[] };
  const arr = Array.isArray(body)
    ? body
    : Array.isArray(body?.data)
      ? body.data
      : [];
  return arr.map(toSheetdbRow);
}

export async function sheetdbRowsByEmail(opts?: {
  signal?: AbortSignal;
}): Promise<Map<string, SheetdbRow>> {
  const rows = await listSheetdbRows(opts);
  const map = new Map<string, SheetdbRow>();
  // If the same email appears twice (re-submission), keep the most recent —
  // SheetDB returns rows in append order; later wins.
  for (const row of rows) {
    if (row.email) map.set(row.email, row);
  }
  return map;
}
