/**
 * Backfill scholarships.givebutter_discount_code_id by matching legacy
 * discount_codes.code → Givebutter discount code API → numeric ID.
 *
 * Usage:
 *   GIVEBUTTER_API_TOKEN=... pnpm tsx scripts/backfill-scholarship-discount-codes.ts
 */

import { createClient } from "@supabase/supabase-js";

import { GivebutterClient } from "@/lib/givebutter/client";
import type { Database } from "@/types/database";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://exampleprojectrefbbb.supabase.co";
const SUPABASE_SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GB_TOKEN = process.env.GIVEBUTTER_API_TOKEN;

if (!SUPABASE_SERVICE_ROLE) {
  console.error("SUPABASE_SERVICE_ROLE_KEY must be set");
  process.exit(1);
}
if (!GB_TOKEN) {
  console.error("GIVEBUTTER_API_TOKEN must be set");
  process.exit(1);
}

const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_SERVICE_ROLE);
const gb = new GivebutterClient({ token: GB_TOKEN });

async function main() {
  // 1. Find scholarship campaign ID (fallback: hardcoded registration campaign)
  const { data: tier } = await supabase
    .from("givebutter_active_tier")
    .select("campaign_id")
    .eq("tier", "base_dues")
    .single();

  const campaignId = tier?.campaign_id ?? 571563; // Waffles & House Registration 2026
  console.log(`Using campaign_id=${campaignId}`);

  // 2. Find scholarships that need backfill
  const { data: blocked } = await supabase
    .from("scholarships")
    .select("id, discount_code_id, givebutter_discount_code_id")
    .in("status", ["assigned", "used", "expired"])
    .is("givebutter_discount_code_id", null)
    .not("discount_code_id", "is", null);

  if (!blocked?.length) {
    console.log("Nothing to backfill.");
    return;
  }

  // Fetch legacy code strings
  const legacyIds = [...new Set(blocked.map((s) => s.discount_code_id))];
  const { data: legacyCodes } = await supabase.from("discount_codes").select("id, code").in("id", legacyIds);
  const legacyMap = new Map(legacyCodes?.map((c) => [c.id, c.code.toUpperCase()]) ?? []);

  let updated = 0;
  let skipped = 0;
  const missing: string[] = [];

  for (const scholarship of blocked) {
    const legacyCode = legacyMap.get(scholarship.discount_code_id ?? "");
    if (!legacyCode) {
      console.warn(`  SKIP scholarship ${scholarship.id}: legacy code not found`);
      skipped++;
      continue;
    }

    // Search Givebutter by code string (not paginating all codes)
    const result = await gb.listDiscountCodes(campaignId, { code: legacyCode });
    const match = result.data.find((c) => c.code.toUpperCase() === legacyCode);

    if (!match) {
      console.warn(`  SKIP ${legacyCode}: not found in Givebutter campaign ${campaignId}`);
      missing.push(legacyCode);
      skipped++;
      continue;
    }

    const { error } = await supabase
      .from("scholarships")
      .update({ givebutter_discount_code_id: match.id })
      .eq("id", scholarship.id);

    if (error) {
      console.error(`  FAIL ${scholarship.id} (${legacyCode}): ${error.message}`);
      skipped++;
    } else {
      console.log(`  OK   ${legacyCode} → gb_id=${match.id}`);
      updated++;
    }
  }

  console.log(`\nDone. Updated=${updated} Skipped=${skipped}`);
  if (missing.length) {
    console.log(`Missing codes (not in Givebutter): ${missing.join(", ")}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
