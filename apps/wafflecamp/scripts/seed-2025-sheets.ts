/**
 * Seed 2025 Data from Google Sheets (Card #168)
 *
 * Imports real 2025 data from two Google Sheets via SheetDB APIs into
 * local Supabase. Idempotent — safe to re-run.
 * (Admin app sync uses SHEETDB_EXPORT_API_ID + multi-tab export; this script
 * still expects the legacy SHEETDB_CAMPER_INFO_API_ID and SHEETDB_PURCHASE_LIST_API_ID.)
 *
 * Usage:
 *   npx tsx scripts/seed-2025-sheets.ts              # Full import
 *   npx tsx scripts/seed-2025-sheets.ts --dry-run     # Preview only
 *   npx tsx scripts/seed-2025-sheets.ts --tab=roster  # Single tab
 */

import { config } from "dotenv";

config({ path: ".env.local" });

import { createClient } from "@supabase/supabase-js";

import { sheetdb } from "../src/lib/sheetdb/client";
import {
  type ImportStats,
  mapInventoryCategory,
  mapServiceType,
  mapShelterType,
  newStats,
  parseAmount,
  parseDate,
  parseDatetime,
  parseEmergencyContact,
  parsePhone,
  parseQuantity,
  parseRvAmperage,
  printStats,
  splitName,
} from "./lib/parse-helpers";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const camperInfoApiId = process.env.SHEETDB_CAMPER_INFO_API_ID;
const purchaseListApiId = process.env.SHEETDB_PURCHASE_LIST_API_ID;

if (!supabaseUrl || !supabaseServiceKey) {
  process.exit(1);
}
if (!camperInfoApiId || !purchaseListApiId) {
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);
const camperSheet = sheetdb(camperInfoApiId);
const purchaseSheet = sheetdb(purchaseListApiId);

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const tabArg = args.find((a) => a.startsWith("--tab="))?.split("=")[1];

const YEAR = 2025;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Resolve a profile by email, return user id or null */
async function findProfileByEmail(email: string): Promise<string | null> {
  const { data } = await supabase.from("profiles").select("id").eq("email", email).maybeSingle();
  return data?.id ?? null;
}

/** Create an auth user + profile (trigger auto-creates profile row) */
async function ensureUser(email: string, firstName: string, lastName: string): Promise<string | null> {
  // Check existing
  const existing = await findProfileByEmail(email);
  if (existing) return existing;

  if (DRY_RUN) {
    return null;
  }

  const { data: authUser, error } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { name: `${firstName} ${lastName}`.trim() },
  });

  if (error || !authUser.user) {
    return null;
  }

  return authUser.user.id;
}

function shouldRun(tab: string): boolean {
  return !tabArg || tabArg === tab;
}

function omitUndefinedFields(obj: Record<string, unknown>): void {
  for (const key of Object.keys(obj)) {
    if (obj[key] === undefined) {
      delete obj[key];
    }
  }
}

async function processCampRosterRow(row: Record<string, string>, stats: ImportStats): Promise<void> {
  const email = (row.Email || "").toLowerCase().trim();
  if (!email?.includes("@")) {
    stats.skipped++;
    return;
  }

  try {
    const { first_name, last_name } = splitName(row.Name || "");
    const existing = await findProfileByEmail(email);
    const userId = existing || (await ensureUser(email, first_name, last_name));

    if (!userId) {
      if (DRY_RUN) stats.created++;
      else stats.errors++;
      return;
    }

    const ec = parseEmergencyContact(row["Emergency Contact"]);
    const ticketStatus = (row["BM Tickets Secured"] || "").toUpperCase() === "YES" ? "have_ticket" : null;

    const update: Record<string, unknown> = {
      first_name,
      last_name,
      phone: parsePhone(row["Phone Number"]) ?? undefined,
      emergency_contact: ec.name ? `${ec.name}${ec.phone ? ` ${ec.phone}` : ""}` : undefined,
      arrival_date: parseDate(row["Arrival Date"]) ?? undefined,
      departure_date: parseDate(row["Departure Date"]) ?? undefined,
      role: "member",
      status: "active",
      is_attending_this_year: true,
      invited_at: null, // NULL = imported, not yet invited
    };

    if (ticketStatus) {
      update.ticket_status = ticketStatus;
    }

    omitUndefinedFields(update);

    if (DRY_RUN) {
      existing ? stats.updated++ : stats.created++;
      return;
    }

    const { error } = await supabase.from("profiles").update(update).eq("id", userId);

    if (error) {
      stats.errors++;
    } else {
      existing ? stats.updated++ : stats.created++;
    }
  } catch (_err) {
    stats.errors++;
  }
}

// ---------------------------------------------------------------------------
// Step 1: Camp Roster → profiles
// ---------------------------------------------------------------------------

async function importCampRoster(): Promise<void> {
  const stats = newStats();

  // Camp Roster is the default tab (no sheet param needed)
  const rows = await camperSheet.read<Record<string, string>>();

  for (const row of rows) {
    await processCampRosterRow(row, stats);
  }

  printStats("Camp Roster", stats);
}

// ---------------------------------------------------------------------------
// Step 2: Zeffy Data → payments + profile enrichment
// ---------------------------------------------------------------------------

function zeffyDuesType(description: string): string {
  const descLower = description.toLowerCase();
  if (descLower.includes("base dues") || descLower.includes("w&h base")) return "base_dues";
  if (descLower.includes("rv") && descLower.includes("50")) return "rv_50amp";
  if (descLower.includes("rv") && descLower.includes("30")) return "rv_30amp";
  if (descLower.includes("donat")) return "donation";
  return "other";
}

async function enrichProfileFromZeffyRow(userId: string, row: Record<string, string>): Promise<void> {
  const firstName = (row["First name "] || row["First name"] || "").trim();
  const lastName = (row["Last name "] || row["Last name"] || "").trim();
  const phone = parsePhone(row["Phone Number"]);

  if (!firstName && !lastName && !phone) return;

  const profileUpdate: Record<string, unknown> = {};
  if (firstName) profileUpdate.first_name = firstName;
  if (lastName) profileUpdate.last_name = lastName;
  if (phone) {
    const { data: p } = await supabase.from("profiles").select("phone").eq("id", userId).single();
    if (!p?.phone) profileUpdate.phone = phone;
  }
  if (Object.keys(profileUpdate).length > 0) {
    await supabase.from("profiles").update(profileUpdate).eq("id", userId);
  }
}

async function insertZeffyPaymentAndDues(
  userId: string,
  email: string,
  amount: number,
  paymentDate: string | null,
  description: string,
  duesType: string,
  row: Record<string, string>,
  stats: ImportStats,
): Promise<void> {
  const txId = `zeffy-${email}-${paymentDate || "nodate"}-${amount}`;

  if (DRY_RUN) {
    stats.created++;
    return;
  }

  const { data: existingPayment } = await supabase
    .from("payments")
    .select("id")
    .eq("givebutter_transaction_id", txId)
    .maybeSingle();

  if (existingPayment) {
    stats.skipped++;
    return;
  }

  const { data: payment, error: payError } = await supabase
    .from("payments")
    .insert({
      user_id: userId,
      givebutter_transaction_id: txId,
      amount,
      payment_method: "zeffy",
      payment_status: "succeeded",
      payment_date: paymentDate,
      raw_webhook_data: { source: "zeffy_import", original_row: row },
    })
    .select("id")
    .single();

  if (payError || !payment) {
    stats.errors++;
    return;
  }

  const { error: duesError } = await supabase.from("dues_payments").insert({
    payment_id: payment.id,
    user_id: userId,
    description,
    item_type: "ticket",
    price: amount,
    discount: 0,
    total: amount,
    quantity: 1,
    category: duesType === "donation" ? "donation" : "base_dues",
    dues_type: duesType,
    year: YEAR,
  });

  if (duesError) {
    stats.errors++;
    return;
  }

  await enrichProfileFromZeffyRow(userId, row);
  stats.created++;
}

async function processZeffyRow(row: Record<string, string>, stats: ImportStats): Promise<void> {
  const email = (row.Email || "").toLowerCase().trim();
  if (!email?.includes("@")) {
    stats.skipped++;
    return;
  }

  if ((row["Payment Status"] || "").trim() !== "Succeeded") {
    stats.skipped++;
    return;
  }

  try {
    const userId = await findProfileByEmail(email);
    if (!userId) {
      stats.skipped++;
      return;
    }

    const amount = parseAmount(row["Total Amount"]);
    if (!amount || amount <= 0) {
      stats.skipped++;
      return;
    }

    const paymentDate = parseDatetime(row["Payment Date (America/Los_Angeles)"]);
    const description = (row.Details || "").trim();
    const duesType = zeffyDuesType(description);

    await insertZeffyPaymentAndDues(userId, email, amount, paymentDate, description, duesType, row, stats);
  } catch (_err) {
    stats.errors++;
  }
}

async function importZeffyPayments(): Promise<void> {
  const stats = newStats();

  const rows = await camperSheet.read<Record<string, string>>("Zeffy Data");

  for (const row of rows) {
    await processZeffyRow(row, stats);
  }

  printStats("Zeffy Payments", stats);
}

// ---------------------------------------------------------------------------
// Step 3: SS Tix → profiles (ticket fields)
// ---------------------------------------------------------------------------

async function processTicketStatusRow(row: Record<string, string>, stats: ImportStats): Promise<void> {
  const email = (row["Burner Profile email"] || "").toLowerCase().trim();
  if (!email?.includes("@")) {
    stats.skipped++;
    return;
  }

  try {
    const userId = await findProfileByEmail(email);
    if (!userId) {
      stats.skipped++;
      return;
    }

    const gotTickets = (row["Got Tickets"] || "").toUpperCase() === "TRUE";
    const assigned = (row["Assigned?"] || "").trim();

    const update: Record<string, unknown> = {};
    if (gotTickets) update.ticket_status = "have_ticket";
    if (assigned) update.ticket_notes = assigned;

    if (Object.keys(update).length === 0) {
      stats.skipped++;
      return;
    }

    if (DRY_RUN) {
      stats.updated++;
      return;
    }

    const { error } = await supabase.from("profiles").update(update).eq("id", userId);

    if (error) {
      stats.errors++;
    } else {
      stats.updated++;
    }
  } catch (_err) {
    stats.errors++;
  }
}

async function importTicketStatus(): Promise<void> {
  const stats = newStats();

  const rows = await camperSheet.read<Record<string, string>>("SS Tix");

  for (const row of rows) {
    await processTicketStatusRow(row, stats);
  }

  printStats("SS Tix", stats);
}

// ---------------------------------------------------------------------------
// Step 4: Shelter → shelters + shelter_assignments
// ---------------------------------------------------------------------------

async function importShelters(): Promise<void> {
  const stats = newStats();

  const rows = await camperSheet.read<Record<string, string>>("Shelter");

  // Group by "Shelter Count" to deduplicate (446 rows → ~50 shelters)
  const shelterGroups = new Map<
    string,
    { lead: string; type: string; length: string; maxOcc: string; occupants: string[]; rows: Record<string, string>[] }
  >();

  for (const row of rows) {
    const shelterKey = (row["Shelter Count"] || "").trim();
    if (!shelterKey) continue;

    const group = shelterGroups.get(shelterKey) || {
      lead: "",
      type: "",
      length: "",
      maxOcc: "",
      occupants: [],
      rows: [],
    };

    // Take lead/type/etc from first row that has data
    if (!group.lead && row["SHELTER LEADS"]) group.lead = row["SHELTER LEADS"].trim();
    if (!group.type && row.SHELTER) group.type = row.SHELTER.trim();
    if (!group.length && row["Sheltar Length"]) group.length = row["Sheltar Length"].trim();
    if (!group.maxOcc && row["# PPL IN SHELTER"]) group.maxOcc = row["# PPL IN SHELTER"].trim();

    // Parse occupants from "Confirmed in shelter" (may be multi-line with "- Name")
    const confirmed = (row["Confirmed in shelter "] || row["Confirmed in shelter"] || "").trim();
    if (confirmed) {
      const names = confirmed
        .split(/\n|,/)
        .map((n) => n.replace(/^[-•*]\s*/, "").trim())
        .filter((n) => n.length > 0);
      for (const n of names) {
        if (!group.occupants.includes(n)) group.occupants.push(n);
      }
    }

    group.rows.push(row);
    shelterGroups.set(shelterKey, group);
  }

  // Build name → userId lookup from profiles
  const { data: allProfiles } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, name, email")
    .eq("is_attending_this_year", true);

  const nameToId = new Map<string, string>();
  for (const p of allProfiles || []) {
    const fullName = (p.name || `${p.first_name} ${p.last_name}`).toLowerCase().trim();
    nameToId.set(fullName, p.id);
    // Also index by first name for partial matches
    if (p.first_name) nameToId.set(p.first_name.toLowerCase().trim(), p.id);
  }

  for (const [shelterKey, group] of shelterGroups) {
    try {
      const shelterType = mapShelterType(group.type);
      const rvAmperage = parseRvAmperage(group.type);
      const maxOccupants = Number.parseInt(group.maxOcc, 10) || 1;

      // Resolve lead
      let ownerUserId: string | null = null;
      if (group.lead) {
        ownerUserId = nameToId.get(group.lead.toLowerCase().trim()) ?? null;
        if (!ownerUserId) {
          // Try first name only
          const firstName = group.lead.split(/\s+/)[0].toLowerCase();
          ownerUserId = nameToId.get(firstName) ?? null;
        }
      }

      if (!ownerUserId) {
        stats.skipped++;
        continue;
      }

      if (DRY_RUN) {
        stats.created++;
        continue;
      }

      // Check if shelter already exists
      const { data: existingShelter } = await supabase
        .from("shelters")
        .select("id")
        .eq("name", shelterKey)
        .eq("year", YEAR)
        .maybeSingle();

      let shelterId: string;

      if (existingShelter) {
        shelterId = existingShelter.id;
        stats.skipped++;
      } else {
        const shelterInsert: Record<string, unknown> = {
          owner_user_id: ownerUserId,
          name: shelterKey,
          shelter_type: shelterType,
          max_occupants: maxOccupants,
          year: YEAR,
        };

        if (rvAmperage) shelterInsert.rv_amperage = rvAmperage;
        if (shelterType === "rv" && group.length) {
          const ft = Number.parseInt(group.length, 10);
          if (!Number.isNaN(ft)) shelterInsert.rv_length_ft = ft;
        }
        if (shelterType !== "rv" && group.length) {
          shelterInsert.shelter_description = group.length;
        }

        const { data: newShelter, error } = await supabase.from("shelters").insert(shelterInsert).select("id").single();

        if (error || !newShelter) {
          stats.errors++;
          continue;
        }

        shelterId = newShelter.id;
        stats.created++;
      }

      // Create assignments for occupants
      for (const occupantName of group.occupants) {
        const occupantId = nameToId.get(occupantName.toLowerCase().trim());
        if (!occupantId) continue;

        const { error: assignError } = await supabase.from("shelter_assignments").upsert(
          {
            shelter_id: shelterId,
            user_id: occupantId,
            is_owner: occupantId === ownerUserId,
            status: "confirmed",
          },
          { onConflict: "shelter_id,user_id" },
        );

        if (assignError) {
          // Conflict or other assign error; skip this occupant.
        }
      }
    } catch (_err) {
      stats.errors++;
    }
  }

  printStats("Shelters", stats);
}

// ---------------------------------------------------------------------------
// Steps 5-7: Vendors
// ---------------------------------------------------------------------------

async function importVendors(): Promise<void> {
  const vpStats = newStats();

  const vpRows = await purchaseSheet.read<Record<string, string>>("Vendor Payments");

  const vendorNameToId = new Map<string, string>();

  for (const row of vpRows) {
    const vendorName = (row.Vendor || "").trim();
    if (!vendorName || vendorName.length > 80) {
      // Skip empty rows and long text that's clearly not a vendor name
      vpStats.skipped++;
      continue;
    }

    // Skip rows that look like notes/instructions rather than vendors
    const lowerName = vendorName.toLowerCase();
    if (
      lowerName.includes("deadline") ||
      lowerName.includes("minimum order") ||
      lowerName.includes("the sooner") ||
      lowerName.includes("everything you")
    ) {
      vpStats.skipped++;
      continue;
    }

    try {
      if (DRY_RUN) {
        vpStats.created++;
        continue;
      }

      // Upsert vendor
      const { data: existingVendor } = await supabase
        .from("vendors")
        .select("id")
        .eq("name", vendorName)
        .eq("year", YEAR)
        .maybeSingle();

      let vendorId: string;

      if (existingVendor) {
        vendorId = existingVendor.id;
        vendorNameToId.set(vendorName.toLowerCase(), vendorId);
      } else {
        const { data: newVendor, error } = await supabase
          .from("vendors")
          .insert({
            name: vendorName,
            service_type: mapServiceType(row.Category),
            vendor_type: "contractor",
            year: YEAR,
          })
          .select("id")
          .single();

        if (error || !newVendor) {
          vpStats.errors++;
          continue;
        }
        vendorId = newVendor.id;
        vendorNameToId.set(vendorName.toLowerCase(), vendorId);
        vpStats.created++;
      }

      // Create vendor quote
      const quoteAmount = parseAmount(row["2025 Quote"]);
      const priorYearAmount = parseAmount(row["2024 Total"]);

      if (quoteAmount || priorYearAmount) {
        await supabase.from("vendor_quotes").upsert(
          {
            vendor_id: vendorId,
            year: YEAR,
            quote_amount: quoteAmount,
            prior_year_amount: priorYearAmount,
          },
          { onConflict: "vendor_id,year" },
        );
      }

      // Create vendor payment if amounts exist
      const _balanceDue = parseAmount(row["Balance Due"]);
      const dueDate = parseDate(row["Due Date"]);
      const paidDate = parseDate(row["Date Completed"]);
      const paidVia = (row["Paid Via"] || "").trim();

      if (quoteAmount && quoteAmount > 0) {
        // Check if payment record already exists
        const { data: existingPayment } = await supabase
          .from("vendor_payments")
          .select("id")
          .eq("vendor_id", vendorId)
          .maybeSingle();

        if (!existingPayment) {
          const paymentStatus = paidDate ? "paid" : dueDate && new Date(dueDate) < new Date() ? "overdue" : "pending";

          await supabase.from("vendor_payments").insert({
            vendor_id: vendorId,
            amount: quoteAmount,
            description: `2025 ${row.Category || "service"}`,
            due_date: dueDate,
            paid_date: paidDate,
            status: paymentStatus,
            notes: paidVia || null,
          });
        }
      }
    } catch (_err) {
      vpStats.errors++;
    }
  }

  printStats("Vendor Payments", vpStats);
  const infraStats = newStats();

  const infraRows = await purchaseSheet.read<Record<string, string>>("2025 infrastucture");

  for (const row of infraRows) {
    const vendorName = (row.Vendor || "").trim();
    if (!vendorName) {
      infraStats.skipped++;
      continue;
    }

    // Skip equipment inventory lines (e.g., "50ft x 50 Amp Cables = 28 Count")
    if (/^\d+\s*(ft|amp|wire|count)/i.test(vendorName) || vendorName.includes("= ")) {
      infraStats.skipped++;
      continue;
    }

    // Skip header/note rows
    if (vendorName.toLowerCase().startsWith("after ")) {
      infraStats.skipped++;
      continue;
    }

    try {
      // Find the vendor created in step 5
      let vendorId = vendorNameToId.get(vendorName.toLowerCase());
      if (!vendorId) {
        const { data: v } = await supabase
          .from("vendors")
          .select("id")
          .eq("name", vendorName)
          .eq("year", YEAR)
          .maybeSingle();
        vendorId = v?.id;
      }

      if (!vendorId) {
        if (DRY_RUN) {
          infraStats.created++;
          continue;
        }

        // Create vendor if not found (infra tab uses "Sector" not "Category")
        const { data: newVendor, error } = await supabase
          .from("vendors")
          .insert({
            name: vendorName,
            service_type: mapServiceType(row.Sector || row.Category),
            vendor_type: "contractor",
            year: YEAR,
          })
          .select("id")
          .single();

        if (error || !newVendor) {
          infraStats.errors++;
          continue;
        }
        const id = newVendor.id;
        vendorId = id;
        vendorNameToId.set(vendorName.toLowerCase(), id);
        infraStats.created++;
      }

      // Update outreach info on vendor_quotes
      const emailSentField = (row["Email Sent?/Date / Name"] || "").trim();
      const estimateReceived = (row["Estimate Recieved?"] || "").toLowerCase().includes("received");

      // Extract date from "Sent M/D/YYYY" pattern
      let emailSentAt: string | null = null;
      const sentMatch = emailSentField.match(/sent\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
      if (sentMatch) emailSentAt = parseDatetime(sentMatch[1]);

      if (DRY_RUN) {
        infraStats.updated++;
        continue;
      }

      const quoteUpdate: Record<string, unknown> = {};
      if (emailSentAt) quoteUpdate.email_sent_at = emailSentAt;
      if (estimateReceived) quoteUpdate.estimate_received = true;

      if (Object.keys(quoteUpdate).length > 0) {
        await supabase.from("vendor_quotes").upsert(
          {
            vendor_id: vendorId,
            year: YEAR,
            ...quoteUpdate,
          },
          { onConflict: "vendor_id,year" },
        );
        infraStats.updated++;
      } else {
        infraStats.skipped++;
      }
    } catch (_err) {
      infraStats.errors++;
    }
  }

  printStats("2025 Infrastructure", infraStats);
  const opStats = newStats();

  const opRows = await purchaseSheet.read<Record<string, string>>("On Playa Vendor");

  for (const row of opRows) {
    const vendorName = (row.Vendor || "").trim();
    if (!vendorName) {
      opStats.skipped++;
      continue;
    }

    try {
      if (DRY_RUN) {
        opStats.created++;
        continue;
      }

      const { data: existing } = await supabase
        .from("vendors")
        .select("id")
        .eq("name", vendorName)
        .eq("year", YEAR)
        .maybeSingle();

      if (existing) {
        // Update with on-playa fields
        await supabase
          .from("vendors")
          .update({
            vendor_type: "on_playa",
            contact_name: (row.Contacts || "").trim() || null,
            contact_phone: parsePhone(row.Phone) || null,
            contact_email: (row.Email || "").trim() || null,
            website: (row.Website || "").trim() || null,
            on_playa_address: (row["On Playa address"] || "").trim() || null,
          })
          .eq("id", existing.id);
        opStats.updated++;
      } else {
        const { error } = await supabase.from("vendors").insert({
          name: vendorName,
          service_type: mapServiceType(row.Category),
          vendor_type: "on_playa",
          contact_name: (row.Contacts || "").trim() || null,
          contact_phone: parsePhone(row.Phone) || null,
          contact_email: (row.Email || "").trim() || null,
          website: (row.Website || "").trim() || null,
          on_playa_address: (row["On Playa address"] || "").trim() || null,
          year: YEAR,
        });

        if (error) {
          opStats.errors++;
        } else {
          opStats.created++;
        }
      }
    } catch (_err) {
      opStats.errors++;
    }
  }

  printStats("On Playa Vendors", opStats);
}

// ---------------------------------------------------------------------------
// Step 8: 2025 Chilly Inventory → inventory_items
// ---------------------------------------------------------------------------

async function importInventory(): Promise<void> {
  const stats = newStats();

  const rows = await purchaseSheet.read<Record<string, string>>("2025 Chilly Inventory");

  for (const row of rows) {
    const itemName = (row.Item || "").trim();
    if (!itemName) {
      stats.skipped++;
      continue;
    }

    try {
      if (DRY_RUN) {
        stats.created++;
        continue;
      }

      // Check if item already exists
      const { data: existing } = await supabase
        .from("inventory_items")
        .select("id")
        .eq("name", itemName)
        .eq("year", YEAR)
        .maybeSingle();

      if (existing) {
        stats.skipped++;
        continue;
      }

      const { error } = await supabase.from("inventory_items").insert({
        name: itemName,
        category: mapInventoryCategory(row.Category),
        quantity_on_hand: parseQuantity(row.count),
        notes: (row.vendor || "").trim() || null,
        year: YEAR,
      });

      if (error) {
        stats.errors++;
      } else {
        stats.created++;
      }
    } catch (_err) {
      stats.errors++;
    }
  }

  printStats("Inventory", stats);
}

// ---------------------------------------------------------------------------
// Step 9: 2024 Timeline → important_dates
// ---------------------------------------------------------------------------

async function importTimeline(): Promise<void> {
  const stats = newStats();

  const rows = await purchaseSheet.read<Record<string, string>>("2024 Timeline");

  for (const row of rows) {
    const dateStr = (row.Date || "").trim();
    const itemText = (row.Item || "").trim();
    if (!dateStr || !itemText) {
      stats.skipped++;
      continue;
    }

    try {
      const date = parseDate(dateStr);
      if (!date) {
        stats.skipped++;
        continue;
      }

      // Lines start with "- " bullets; first line is title, rest is description
      const lines = itemText
        .split("\n")
        .map((l) => l.replace(/^[-•*]\s*/, "").trim())
        .filter(Boolean);
      const title = lines[0] || itemText;
      const description = lines.length > 1 ? lines.slice(1).join("\n") : null;

      if (DRY_RUN) {
        stats.created++;
        continue;
      }

      // Check if already exists
      const { data: existing } = await supabase
        .from("important_dates")
        .select("id")
        .eq("title", title)
        .eq("date", date)
        .eq("year", 2024)
        .maybeSingle();

      if (existing) {
        stats.skipped++;
        continue;
      }

      const { error } = await supabase.from("important_dates").insert({
        title,
        description,
        date,
        category: "event",
        year: 2024, // This is 2024 timeline data
      });

      if (error) {
        stats.errors++;
      } else {
        stats.created++;
      }
    } catch (_err) {
      stats.errors++;
    }
  }

  printStats("Timeline", stats);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  if (shouldRun("roster")) await importCampRoster();
  if (shouldRun("zeffy")) await importZeffyPayments();
  if (shouldRun("tickets")) await importTicketStatus();
  if (shouldRun("shelters")) await importShelters();
  if (shouldRun("vendors")) await importVendors();
  if (shouldRun("inventory")) await importInventory();
  if (shouldRun("timeline")) await importTimeline();
}

main().catch((_err) => {
  process.exit(1);
});
