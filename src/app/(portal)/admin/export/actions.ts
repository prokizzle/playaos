"use server";

import { isRvType, type ShelterType } from "@/lib/contracts/shelters";
import { createClient } from "@/lib/supabase/server";

interface ExportResult {
  filename: string;
  content: string;
  contentType: string;
}

function escapeCSV(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCSV(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const headerRow = headers.map(escapeCSV).join(",");
  const dataRows = rows.map((row) => row.map(escapeCSV).join(","));
  return [headerRow, ...dataRows].join("\n");
}

/**
 * Export Master Packet: Roster with emergency contacts and vendor contracts
 */
export async function exportMasterPacket(): Promise<ExportResult> {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get attending user_ids from member_camp_years with travel dates
  const { data: campYears } = await supabase
    .from("member_camp_years")
    .select("user_id, arrival_date, departure_date")
    .eq("year", year);

  const attendingIds = campYears?.map((cy) => cy.user_id) ?? [];
  const campYearMap = new Map(campYears?.map((cy) => [cy.user_id, cy]) ?? []);

  // Fetch member profiles for attending members
  const { data: profiles } =
    attendingIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, name, email, phone, emergency_contact, dietary_restrictions")
          .in("id", attendingIds)
          .order("name")
      : { data: [] };

  // Fetch vendors
  const { data: vendors } = await supabase
    .from("vendors")
    .select(`
      name,
      service_type,
      contact_name,
      contact_email,
      contact_phone,
      contract_url,
      notes
    `)
    .eq("year", year)
    .order("name");

  // Build roster CSV
  const rosterHeaders = ["Name", "Email", "Phone", "Arrival", "Departure", "Emergency Contact", "Dietary Restrictions"];

  const rosterRows = (profiles || []).map((m) => {
    const cy = campYearMap.get(m.id);
    return [
      m.name,
      m.email,
      m.phone,
      cy?.arrival_date,
      cy?.departure_date,
      m.emergency_contact,
      Array.isArray(m.dietary_restrictions) ? m.dietary_restrictions.join(", ") : m.dietary_restrictions,
    ];
  });

  const rosterCSV = toCSV(rosterHeaders, rosterRows);

  // Build vendors CSV
  const vendorHeaders = ["Vendor", "Service Type", "Contact", "Email", "Phone", "Contract URL", "Notes"];
  const vendorRows = (vendors || []).map((v) => [
    v.name,
    v.service_type,
    v.contact_name,
    v.contact_email,
    v.contact_phone,
    v.contract_url,
    v.notes,
  ]);
  const vendorCSV = toCSV(vendorHeaders, vendorRows);

  // Combine into one file
  const content = `=== MEMBER ROSTER ===\n${rosterCSV}\n\n=== VENDOR CONTRACTS ===\n${vendorCSV}`;

  return {
    filename: `master-packet-${year}.csv`,
    content,
    contentType: "text/csv",
  };
}

/**
 * Export Kitchen Packet: Daily headcount matrix and dietary reports
 */
export async function exportKitchenPacket(): Promise<ExportResult> {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Fetch daily headcount
  const { data: headcounts } = await supabase.from("daily_headcount").select("*").order("date_value");

  // Get attending user_ids
  const { data: attendingCampYears } = await supabase.from("member_camp_years").select("user_id").eq("year", year);
  const attendingUserIds = attendingCampYears?.map((cy) => cy.user_id) ?? [];

  // Fetch dietary restrictions summary for attending members
  const { data: members } =
    attendingUserIds.length > 0
      ? await supabase
          .from("profiles")
          .select("name, dietary_restrictions")
          .in("id", attendingUserIds)
          .not("dietary_restrictions", "is", null)
          .order("name")
      : { data: [] };

  // Fetch menu items
  const { data: menuItems } = await supabase
    .from("menu_items")
    .select("date, meal_type, name, description, per_capita_quantity")
    .eq("year", year)
    .order("date")
    .order("meal_type");

  // Build headcount CSV
  const headcountHeaders = [
    "Date",
    "Total Present",
    "Vegans",
    "Vegetarians",
    "Gluten-Free",
    "Dairy-Free",
    "Nut Allergies",
  ];
  const headcountRows = (headcounts || []).map((h) => [
    h.date_value,
    h.total_present,
    h.vegans,
    h.vegetarians,
    h.gluten_free,
    h.dairy_free,
    h.nut_allergies,
  ]);
  const headcountCSV = toCSV(headcountHeaders, headcountRows);

  // Build dietary CSV
  const dietaryHeaders = ["Name", "Dietary Restrictions"];
  const dietaryRows = (members || []).map((m) => [
    m.name,
    Array.isArray(m.dietary_restrictions) ? m.dietary_restrictions.join(", ") : m.dietary_restrictions,
  ]);
  const dietaryCSV = toCSV(dietaryHeaders, dietaryRows);

  // Build menu CSV
  const menuHeaders = ["Date", "Meal", "Item", "Description", "Per Capita Qty"];
  const menuRows = (menuItems || []).map((m) => [m.date, m.meal_type, m.name, m.description, m.per_capita_quantity]);
  const menuCSV = toCSV(menuHeaders, menuRows);

  const content = `=== DAILY HEADCOUNT ===\n${headcountCSV}\n\n=== DIETARY RESTRICTIONS ===\n${dietaryCSV}\n\n=== MENU ITEMS ===\n${menuCSV}`;

  return {
    filename: `kitchen-packet-${year}.csv`,
    content,
    contentType: "text/csv",
  };
}

/**
 * Export Infrastructure Packet: Power grid load sheets and shelter/RV maps
 */
export async function exportInfrastructurePacket(): Promise<ExportResult> {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Fetch shelters with members
  const { data: shelters } = await supabase
    .from("shelters")
    .select(`
      name,
      shelter_type,
      rv_length_ft,
      rv_amperage,
      max_occupants,
      shelter_assignments(
        profile:profiles!shelter_assignments_user_id_fkey(name)
      )
    `)
    .eq("year", year)
    .order("shelter_type")
    .order("name");

  // Build shelter list CSV
  const shelterHeaders = ["Name", "Type", "RV Length (ft)", "Amperage", "Max Occupants", "Members"];
  const shelterRows = (shelters || []).map((s) => {
    const members =
      s.shelter_assignments
        ?.map((a: { profile: { name: string | null } }) => a.profile?.name ?? "Unknown")
        .join("; ") || "";
    return [s.name, s.shelter_type, s.rv_length_ft, s.rv_amperage, s.max_occupants, members];
  });
  const shelterCSV = toCSV(shelterHeaders, shelterRows);

  // Calculate power grid summary
  const powerSummary = (shelters || [])
    .filter((s) => isRvType(s.shelter_type as ShelterType) && s.rv_amperage)
    .reduce(
      (acc, s) => {
        const amp = s.rv_amperage as number;
        if (amp <= 30) acc.amp30 += 1;
        else if (amp <= 50) acc.amp50 += 1;
        else acc.amp100 += 1;
        return acc;
      },
      { amp30: 0, amp50: 0, amp100: 0 },
    );

  const powerHeaders = ["Amperage", "Count"];
  const powerRows = [
    ["30 Amp", powerSummary.amp30],
    ["50 Amp", powerSummary.amp50],
    ["100 Amp", powerSummary.amp100],
  ];
  const powerCSV = toCSV(powerHeaders, powerRows);

  const content = `=== SHELTER LIST ===\n${shelterCSV}\n\n=== POWER REQUIREMENTS ===\n${powerCSV}`;

  return {
    filename: `infrastructure-packet-${year}.csv`,
    content,
    contentType: "text/csv",
  };
}

/**
 * Export Build/Strike Packet: Container loading manifests and task lists
 */
export async function exportBuildStrikePacket(): Promise<ExportResult> {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Fetch build/strike tasks
  const { data: tasks } = await supabase
    .from("tasks")
    .select("title, description, phase, team, due_date, min_people_required, is_safety_critical")
    .eq("year", year)
    .in("phase", ["build_week", "strike"])
    .order("due_date")
    .order("phase");

  // Fetch inventory by location (for container manifests)
  const { data: inventory } = await supabase
    .from("inventory_items")
    .select("name, category, quantity_on_hand, location, packing_priority, load_last")
    .eq("year", year)
    .order("location")
    .order("packing_priority", { nullsFirst: false })
    .order("name");

  // Build tasks CSV
  const taskHeaders = ["Task", "Description", "Phase", "Team", "Due Date", "Min People", "Safety Critical"];
  const taskRows = (tasks || []).map((t) => [
    t.title,
    t.description,
    t.phase,
    t.team,
    t.due_date,
    t.min_people_required,
    t.is_safety_critical ? "YES" : "",
  ]);
  const taskCSV = toCSV(taskHeaders, taskRows);

  // Build inventory manifest CSV
  const inventoryHeaders = ["Item", "Category", "Qty", "Location", "Pack Priority", "Load Last"];
  const inventoryRows = (inventory || []).map((i) => [
    i.name,
    i.category,
    i.quantity_on_hand,
    i.location,
    i.packing_priority,
    i.load_last ? "YES" : "",
  ]);
  const inventoryCSV = toCSV(inventoryHeaders, inventoryRows);

  const content = `=== BUILD/STRIKE TASKS ===\n${taskCSV}\n\n=== INVENTORY MANIFEST ===\n${inventoryCSV}`;

  return {
    filename: `build-strike-packet-${year}.csv`,
    content,
    contentType: "text/csv",
  };
}

/**
 * Export all packets
 */
export async function exportAllPackets(): Promise<ExportResult[]> {
  const [master, kitchen, infrastructure, buildStrike] = await Promise.all([
    exportMasterPacket(),
    exportKitchenPacket(),
    exportInfrastructurePacket(),
    exportBuildStrikePacket(),
  ]);

  return [master, kitchen, infrastructure, buildStrike];
}
