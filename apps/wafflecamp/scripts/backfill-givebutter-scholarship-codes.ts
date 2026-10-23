import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";

import { GivebutterClient } from "../src/lib/givebutter/client";
import type { Database, Tables } from "../src/types/database";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

config({ path: process.env.ENV_FILE || ".env.local" });

const NOW = new Date();
const STAMP = NOW.toISOString().replace(/\D/g, "");
const OUT_DIR = join(process.cwd(), "scripts/output");
const MAX_BACKFILL_PAGES = 200;
const UNSAFE_CSV_CELL_PREFIX = /^[=+\-@\t\r\n]/;
const TRIMMED_UNSAFE_CSV_CELL_PREFIX = /^[=+\-@]/;

type ScholarshipBackfillRow = Pick<
  Tables<"scholarships">,
  "id" | "user_id" | "promo_code" | "year" | "givebutter_discount_code_id"
>;

interface GivebutterCodeMatch {
  id: number;
  code: string;
  active: boolean;
  used: number;
}

interface OrphanRow {
  scholarship_id: string;
  user_id: string;
  promo_code: string;
  year: number;
  reason: string;
}

interface ConflictRow {
  scholarship_id: string;
  promo_code: string;
  matched_gb_ids: number[];
}

interface DuplicatePromoCodeRow {
  promo_code_key: string;
  promo_codes: string[];
  scholarship_ids: string[];
  count: number;
}

function toSafeCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const prefixed =
    UNSAFE_CSV_CELL_PREFIX.test(raw) || TRIMMED_UNSAFE_CSV_CELL_PREFIX.test(raw.trimStart()) ? `'${raw}` : raw;
  return `"${prefixed.replace(/"/g, '""')}"`;
}

function writeCsv<T extends object>(name: string, rows: T[]): string | null {
  if (rows.length === 0) return null;

  mkdirSync(OUT_DIR, { recursive: true });
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.join(","),
    ...rows.map((row) => {
      const record = row as Record<string, unknown>;
      return headers.map((header) => toSafeCsvCell(record[header])).join(",");
    }),
  ];
  const path = join(OUT_DIR, `${name}-${STAMP}.csv`);
  writeFileSync(path, lines.join("\n"), { flag: "wx" });
  return path;
}

export async function main(): Promise<void> {
  if (process.env.SCHOLARSHIPS_MAINTENANCE_MODE !== "true") {
    throw new Error("Enable SCHOLARSHIPS_MAINTENANCE_MODE=true before running this backfill");
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (!supabaseUrl || !serviceRole) {
    throw new Error("SUPABASE_URL + (SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY) required");
  }

  const supabase = createClient<Database>(supabaseUrl, serviceRole, {
    auth: { persistSession: false },
  });
  const client = new GivebutterClient({ readonly: true });
  const backfillYearRaw = process.env.BACKFILL_YEAR;
  if (!backfillYearRaw) throw new Error("BACKFILL_YEAR is required");
  const backfillYear = Number(backfillYearRaw);
  if (!Number.isInteger(backfillYear)) throw new Error("BACKFILL_YEAR must be an integer");

  const { data: tier, error: tierError } = await supabase
    .from("givebutter_active_tier")
    .select("campaign_id")
    .eq("tier", "base_dues")
    .maybeSingle();
  if (tierError || !tier) {
    throw new Error(`No active Base Dues tier configured: ${tierError?.message ?? "missing row"}`);
  }
  const campaignId = tier.campaign_id;

  const gbCodes: GivebutterCodeMatch[] = [];
  let page = 1;
  while (true) {
    if (page > MAX_BACKFILL_PAGES) {
      throw new Error(`Givebutter pagination exceeded safety limit (${MAX_BACKFILL_PAGES} pages)`);
    }

    const { data, meta } = await client.listDiscountCodes(campaignId, { page });
    for (const code of data) {
      gbCodes.push({ id: code.id, code: code.code, active: code.active, used: code.used });
    }
    if (meta.current_page >= meta.last_page) break;
    page++;
  }
  console.log(`Loaded ${gbCodes.length} Givebutter codes for campaign ${campaignId}`);

  const byCode = new Map<string, GivebutterCodeMatch[]>();
  for (const code of gbCodes) {
    const key = code.code.trim().toUpperCase();
    const bucket = byCode.get(key) ?? [];
    bucket.push(code);
    byCode.set(key, bucket);
  }

  const { data: yearScholarships, error: scholarshipError } = await supabase
    .from("scholarships")
    .select("id, user_id, promo_code, year, givebutter_discount_code_id")
    .eq("year", backfillYear)
    .in("status", ["assigned", "used"])
    .returns<ScholarshipBackfillRow[]>();
  if (scholarshipError) throw new Error(scholarshipError.message);

  const scholarshipsByPromoCode = new Map<string, ScholarshipBackfillRow[]>();
  for (const scholarship of yearScholarships ?? []) {
    const key = scholarship.promo_code.trim().toUpperCase();
    const bucket = scholarshipsByPromoCode.get(key) ?? [];
    bucket.push(scholarship);
    scholarshipsByPromoCode.set(key, bucket);
  }

  const duplicates: DuplicatePromoCodeRow[] = [];
  for (const [promoCodeKey, rows] of scholarshipsByPromoCode.entries()) {
    if (rows.length <= 1 || rows.every((row) => row.givebutter_discount_code_id !== null)) continue;
    duplicates.push({
      promo_code_key: promoCodeKey,
      promo_codes: [...new Set(rows.map((row) => row.promo_code))],
      scholarship_ids: rows.map((row) => row.id),
      count: rows.length,
    });
  }

  if (duplicates.length > 0) {
    const duplicatesPath = writeCsv("duplicates", duplicates);
    console.error(`Duplicate scholarship promo codes detected: ${duplicates.length}  ${duplicatesPath ?? ""}`);
    console.error("RESOLVE DUPLICATES MANUALLY BEFORE RE-RUNNING.");
    process.exit(3);
  }

  const scholarships = (yearScholarships ?? []).filter(
    (scholarship) => scholarship.givebutter_discount_code_id === null,
  );

  let backfilled = 0;
  const orphans: OrphanRow[] = [];
  const conflicts: ConflictRow[] = [];
  const plannedUpdates: Array<{ scholarshipId: string; gb: GivebutterCodeMatch }> = [];

  for (const scholarship of scholarships ?? []) {
    const key = scholarship.promo_code.trim().toUpperCase();
    const matches = byCode.get(key) ?? [];

    if (matches.length === 0) {
      orphans.push({
        scholarship_id: scholarship.id,
        user_id: scholarship.user_id,
        promo_code: scholarship.promo_code,
        year: scholarship.year,
        reason: "No Givebutter code matches",
      });
      continue;
    }

    if (matches.length > 1) {
      conflicts.push({
        scholarship_id: scholarship.id,
        promo_code: scholarship.promo_code,
        matched_gb_ids: matches.map((match) => match.id),
      });
      continue;
    }

    plannedUpdates.push({ scholarshipId: scholarship.id, gb: matches[0] });
  }

  const orphansPath = writeCsv("orphans", orphans);
  const conflictsPath = writeCsv("conflicts", conflicts);

  if (conflicts.length > 0) {
    console.log(`Backfilled: ${backfilled}`);
    console.log(`Orphaned:   ${orphans.length}  ${orphansPath ?? ""}`);
    console.log(`Conflicts:  ${conflicts.length}  ${conflictsPath ?? ""}`);
    console.error("RESOLVE CONFLICTS MANUALLY BEFORE RE-RUNNING.");
    process.exit(2);
  }

  for (const { scholarshipId, gb } of plannedUpdates) {
    const syncedAt = new Date().toISOString();
    const nextStatus = gb.used > 0 ? "used" : gb.active ? "assigned" : "expired";
    const updatePayload: Record<string, unknown> = {
      givebutter_discount_code_id: gb.id,
      givebutter_active: gb.active,
      givebutter_used: gb.used,
      givebutter_last_synced_at: syncedAt,
      status: nextStatus,
    };
    if (gb.used > 0) {
      updatePayload.used_at = syncedAt;
    }
    const { data: updatedRows, error: updateError } = await supabase
      .from("scholarships")
      .update(updatePayload)
      .eq("id", scholarshipId)
      .is("givebutter_discount_code_id", null)
      .in("status", ["assigned", "used"])
      .select("id");
    if (updateError) {
      throw new Error(`Failed to update scholarship ${scholarshipId}: ${updateError.message}`);
    }
    if (!updatedRows || updatedRows.length === 0) {
      continue;
    }
    backfilled++;
  }

  console.log(`Backfilled: ${backfilled}`);
  console.log(`Orphaned:   ${orphans.length}  ${orphansPath ?? ""}`);
  console.log(`Conflicts:  ${conflicts.length}  ${conflictsPath ?? ""}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
