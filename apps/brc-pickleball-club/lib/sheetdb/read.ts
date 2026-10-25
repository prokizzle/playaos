// lib/sheetdb/read.ts
// Server-only GET of SheetDB rows. Two readers:
//   - listSheetdbRows() → every validated source row, including duplicates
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
import { z } from "zod";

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
  /** Missing/null source cells are unknown, not evidence an answer was collected. */
  missingFields?: string[];
};

const cell = z.union([z.string(), z.number().finite(), z.boolean(), z.null()]);
const rowSchema = z
  .object({
    submitted_at: cell.optional(),
    name: cell.optional(),
    playa_name: cell.optional(),
    email: cell.optional(),
    phone: cell.optional(),
    city: cell.optional(),
    burns: cell.optional(),
    pickleball_level: cell.optional(),
    housing: cell.optional(),
    bike_interest: cell.optional(),
    contribution: cell.optional(),
    notes: cell.optional(),
  })
  .refine((row) => Object.values(row).some((value) => value !== undefined), "No recognized source columns");
const responseSchema = z.union([z.array(rowSchema), z.object({ data: z.array(rowSchema) })]);
const sourceFields = [
  "submitted_at",
  "name",
  "playa_name",
  "email",
  "phone",
  "city",
  "burns",
  "pickleball_level",
  "housing",
  "bike_interest",
  "contribution",
  "notes",
] as const;

export function parseSheetdbRows(body: unknown): SheetdbRow[] {
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) throw new Error("SheetDB response is unavailable or malformed.");
  const rows = Array.isArray(parsed.data) ? parsed.data : parsed.data.data;
  return rows.map((row) => {
    const missingFields = sourceFields.filter((field) => row[field] === undefined || row[field] === null);
    return {
      submitted_at: String(row.submitted_at ?? ""),
      name: String(row.name ?? ""),
      playa_name: String(row.playa_name ?? ""),
      email: String(row.email ?? ""),
      phone: String(row.phone ?? ""),
      city: String(row.city ?? ""),
      burns: String(row.burns ?? ""),
      pickleball_level: String(row.pickleball_level ?? ""),
      housing: String(row.housing ?? ""),
      bike_interest: String(row.bike_interest ?? ""),
      contribution: String(row.contribution ?? ""),
      notes: String(row.notes ?? ""),
      ...(missingFields.length ? { missingFields } : {}),
    };
  });
}

export async function listSheetdbRows(opts?: { signal?: AbortSignal }): Promise<SheetdbRow[]> {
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
  return parseSheetdbRows(await res.json());
}

export async function sheetdbRowsByEmail(opts?: { signal?: AbortSignal }): Promise<Map<string, SheetdbRow>> {
  const rows = await listSheetdbRows(opts);
  const map = new Map<string, SheetdbRow>();
  // Ambiguous source identities are unavailable to legacy enrichment, never last-row-wins.
  const ambiguous = new Set<string>();
  for (const row of rows) {
    const email = row.email.trim().toLowerCase();
    if (!email || ambiguous.has(email)) continue;
    if (map.has(email)) {
      map.delete(email);
      ambiguous.add(email);
    } else map.set(email, row);
  }
  return map;
}
