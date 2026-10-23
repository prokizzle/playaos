/**
 * Seed HTML Contracts into the documents table
 *
 * Inserts the Waffles & House Camp Contract and Liability Waiver
 * as HTML content documents for the current burn year.
 *
 * Usage:
 *   npx tsx scripts/seed-html-contracts.ts
 *   # Point at local Supabase:
 *   SUPABASE_URL_LOCAL=http://127.0.0.1:54321 npx tsx scripts/seed-html-contracts.ts
 *
 * Env vars:
 *   BURN_YEAR        — Override the burn year (defaults to current year)
 *   WAIVERS_DIR      — Override the waivers directory (defaults to data/waivers in the repo root)
 *   ENV_FILE         — Override the dotenv file path (defaults to .env.local)
 */

import { config } from "dotenv";

config({ path: process.env.ENV_FILE || ".env.local" });

import { createClient } from "@supabase/supabase-js";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const supabaseUrl = process.env.SUPABASE_URL_LOCAL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY_LOCAL || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error(
    "ERROR: SUPABASE_URL_LOCAL (or SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY_LOCAL (or SUPABASE_SERVICE_ROLE_KEY) must be set",
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false },
});

const YEAR = process.env.BURN_YEAR ? Number.parseInt(process.env.BURN_YEAR, 10) : new Date().getFullYear();

if (!Number.isFinite(YEAR)) {
  console.error("ERROR: BURN_YEAR must be a valid integer");
  process.exit(1);
}

// Default: committed HTML under data/waivers. Override WAIVERS_DIR to use another folder (e.g. sibling ../waivers).
const WAIVERS_DIR = process.env.WAIVERS_DIR || resolve(__dirname, "../data/waivers");

const contracts = [
  {
    name: "Camp Contract & Good Vibes Agreement",
    description: "Waffles & House camp contract covering the 6 Principles, responsibilities, and code of conduct.",
    file_path: resolve(WAIVERS_DIR, "WH_Camp_Contract_Fun.html"),
    document_type: "required" as const,
  },
  {
    name: "Liability Waiver & Release",
    description:
      "Big Imagination / Waffles & House liability waiver, release of claims, and camp membership agreement.",
    file_path: resolve(WAIVERS_DIR, "WH_Liability_Waiver.html"),
    document_type: "required" as const,
  },
];

async function main() {
  console.log(`\n=== Seeding HTML Contracts for ${YEAR} ===\n`);

  let failures = 0;

  for (const contract of contracts) {
    let htmlContent: string;
    try {
      htmlContent = readFileSync(contract.file_path, "utf-8");
    } catch (error) {
      console.error(`  ERROR reading "${contract.name}": waiver HTML file not found at ${contract.file_path}`);
      console.error(error);
      throw error;
    }

    const { data: existing, error: existingError } = await supabase
      .from("documents")
      .select("id, name")
      .eq("name", contract.name)
      .eq("year", YEAR)
      .maybeSingle();

    if (existingError) {
      console.error(`  ERROR checking existing "${contract.name}":`, existingError.message);
      failures++;
      continue;
    }

    if (existing) {
      const { error } = await supabase
        .from("documents")
        .update({
          html_content: htmlContent,
          description: contract.description,
          file_path: null,
          external_url: null,
        })
        .eq("id", existing.id);

      if (error) {
        console.error(`  ERROR updating "${contract.name}":`, error.message);
        failures++;
      } else {
        console.log(`  UPDATED: "${contract.name}" (id: ${existing.id})`);
      }
    } else {
      const { data: inserted, error } = await supabase
        .from("documents")
        .insert({
          name: contract.name,
          description: contract.description,
          html_content: htmlContent,
          file_path: null,
          external_url: null,
          document_type: contract.document_type,
          year: YEAR,
          is_active: true,
        })
        .select("id, name")
        .single();

      if (error) {
        console.error(`  ERROR inserting "${contract.name}":`, error.message);
        failures++;
      } else {
        console.log(`  INSERTED: "${contract.name}" (id: ${inserted.id})`);
      }
    }
  }

  if (failures > 0) {
    console.error(`\n=== Failed: ${failures} contract(s) ===\n`);
    process.exit(1);
  }

  console.log("\n=== Done ===\n");
}

main().catch((err: unknown) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
