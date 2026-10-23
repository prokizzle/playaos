/**
 * Ops Spreadsheet Data Migration Script
 *
 * Imports existing interview data from the legacy Ops Spreadsheet into the applications table.
 *
 * Usage:
 *   1. Export the "Roster" or "Interview" tab from the Ops Spreadsheet as CSV
 *   2. Place the CSV file at ./data/ops-spreadsheet.csv (or specify path)
 *   3. Run: npx tsx scripts/import-ops-spreadsheet.ts [csv-path]
 *
 * Expected CSV columns (from legacy Ops Spreadsheet):
 *   - Email (required)
 *   - Name (required)
 *   - Phone
 *   - Status (pending, approved, rejected, etc.)
 *   - Referral Source
 *   - Interview Notes
 *   - Application Date
 */

import { createClient } from "@supabase/supabase-js";

import * as fs from "node:fs";
import * as path from "node:path";

// Configure Supabase client with service role for admin access
const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

// Column mapping from Ops Spreadsheet to our schema
interface OpsRow {
  Email: string;
  Name: string;
  Phone?: string;
  Status?: string;
  "Referral Source"?: string;
  "Interview Notes"?: string;
  "Application Date"?: string;
  "Dietary Restrictions"?: string;
  "Arrival Date"?: string;
  "Departure Date"?: string;
}

// Map legacy status to our status enum
function mapStatus(legacyStatus: string | undefined): string {
  const statusMap: Record<string, string> = {
    approved: "approved",
    pending: "pending",
    rejected: "rejected",
    waitlisted: "waitlisted",
    "interview scheduled": "interview_scheduled",
    interviewed: "interview_scheduled",
    paid: "approved", // Paid members are already approved
  };

  if (!legacyStatus) return "pending";
  const normalized = legacyStatus.toLowerCase().trim();
  return statusMap[normalized] || "pending";
}

// Parse CSV (simple implementation - use csv-parse for production)
function parseCSV(content: string): OpsRow[] {
  const lines = content.split("\n").filter((line) => line.trim());
  if (lines.length < 2) return [];

  const headers = lines[0].split(",").map((h) => h.trim().replace(/"/g, ""));
  const rows: OpsRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = lines[i].split(",").map((v) => v.trim().replace(/"/g, ""));
    const row: Record<string, string> = {};
    headers.forEach((header, j) => {
      row[header] = values[j] || "";
    });
    rows.push(row as unknown as OpsRow);
  }

  return rows;
}

async function importData(csvPath: string) {
  if (!fs.existsSync(csvPath)) {
    process.exit(1);
  }

  const content = fs.readFileSync(csvPath, "utf-8");
  const rows = parseCSV(content);

  let _imported = 0;
  let _skipped = 0;
  let _errors = 0;

  for (const row of rows) {
    if (!row.Email) {
      _skipped++;
      continue;
    }

    const email = row.Email.toLowerCase().trim();

    try {
      // Check if user already exists
      const { data: existingProfile } = await supabase.from("profiles").select("id").eq("email", email).single();

      let userId: string;

      if (existingProfile) {
        userId = existingProfile.id;
      } else {
        // Create auth user
        const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
          email,
          email_confirm: true,
        });

        if (authError || !authUser.user) {
          _errors++;
          continue;
        }

        userId = authUser.user.id;

        // Create profile
        const _names = (row.Name || "").split(" ");
        const { error: profileError } = await supabase.from("profiles").insert({
          id: userId,
          email,
          name: row.Name || email.split("@")[0],
          phone: row.Phone || null,
          role: "applicant",
          status: "pending",
          dietary_restrictions: row["Dietary Restrictions"]?.split(",").map((d) => d.trim()) || [],
          arrival_date: row["Arrival Date"] || null,
          departure_date: row["Departure Date"] || null,
        });

        if (profileError) {
          _errors++;
          continue;
        }
      }

      // Check for existing application
      const { data: existingApp } = await supabase
        .from("applications")
        .select("id")
        .eq("user_id", userId)
        .eq("year", new Date().getFullYear())
        .single();

      if (existingApp) {
        _skipped++;
        continue;
      }

      // Create application
      const { error: appError } = await supabase.from("applications").insert({
        user_id: userId,
        status: mapStatus(row.Status),
        referral_source: row["Referral Source"] || null,
        year: new Date().getFullYear(),
        submitted_at: row["Application Date"] || new Date().toISOString(),
        interview_notes: row["Interview Notes"]
          ? [
              {
                content: row["Interview Notes"],
                author: "Legacy Import",
                timestamp: new Date().toISOString(),
              },
            ]
          : null,
      });

      if (appError) {
        _errors++;
        continue;
      }

      _imported++;
    } catch (_err) {
      _errors++;
    }
  }
}

// Main
const csvPath = process.argv[2] || path.join(__dirname, "../data/ops-spreadsheet.csv");
importData(csvPath);
