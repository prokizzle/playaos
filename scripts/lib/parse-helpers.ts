/**
 * Shared parsing utilities for the 2025 sheets seed script.
 * Handles the messy, inconsistent data formats from Google Sheets.
 */

// -- Name parsing --

export function splitName(name: string): {
  first_name: string;
  last_name: string;
} {
  const trimmed = (name || "").trim();
  if (!trimmed) return { first_name: "Unknown", last_name: "" };

  const parts = trimmed.split(/\s+/);
  return {
    first_name: parts[0],
    last_name: parts.slice(1).join(" ") || "",
  };
}

// -- Money parsing --

export function parseAmount(str: string | null | undefined): number | null {
  if (!str) return null;
  const cleaned = str.replace(/[$,\s]/g, "");
  const num = Number.parseFloat(cleaned);
  return Number.isNaN(num) ? null : num;
}

// -- Date parsing --
// Handles: "M/D/YYYY", "M/D/YYYY, H:MM AM", "February 21, 2024", "2024-02-21"

export function parseDate(str: string | null | undefined): string | null {
  if (!str || !str.trim()) return null;
  const s = str.trim();

  // Already ISO
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

  // "M/D/YYYY" or "M/D/YYYY, H:MM AM"
  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slashMatch) {
    const [, m, d, y] = slashMatch;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }

  // Month name lookup (shared across remaining patterns)
  const months: Record<string, string> = {
    january: "01",
    february: "02",
    march: "03",
    april: "04",
    may: "05",
    june: "06",
    july: "07",
    august: "08",
    september: "09",
    october: "10",
    november: "11",
    december: "12",
  };

  // "Month Day, Year" — e.g., "February 21, 2024"
  const longMatch = s.match(
    /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s*(\d{4})/i,
  );
  if (longMatch) {
    const [, month, day, year] = longMatch;
    const mm = months[month.toLowerCase()];
    return `${year}-${mm}-${day.padStart(2, "0")}`;
  }

  // "Month Dayth" without year — e.g., "May 15th", "August 19th", "September 1st"
  const dayOrdinalMatch = s.match(
    /^(?:Early\s+|Mid-?|End\s+of\s+)?(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?/i,
  );
  if (dayOrdinalMatch) {
    const [, month, day, yearStr] = dayOrdinalMatch;
    const mm = months[month.toLowerCase()];
    const year = yearStr || "2024"; // Default to 2024 for timeline data
    return `${year}-${mm}-${day.padStart(2, "0")}`;
  }

  // Month-only — "June", "July", "August" → 1st of month
  // Also handles "Early May" → May 1, "Mid-May" → May 15, "End of April" → April 28
  const monthOnly = s.match(
    /^(?:(Early|Mid|End\s+of)[\s-]+)?(January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+(\d{4}))?$/i,
  );
  if (monthOnly) {
    const [, qualifier, month, yearStr] = monthOnly;
    const mm = months[month.toLowerCase()];
    const year = yearStr || "2024";
    let day = "01";
    if (qualifier) {
      const q = qualifier.toLowerCase().trim();
      if (q === "mid") day = "15";
      else if (q.startsWith("end")) day = "28";
    }
    return `${year}-${mm}-${day}`;
  }

  return null;
}

// Parse datetime with time component for timestamps
export function parseDatetime(str: string | null | undefined): string | null {
  if (!str || !str.trim()) return null;
  const s = str.trim();

  // "M/D/YYYY, H:MM AM" format (Zeffy)
  const dtMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (dtMatch) {
    const [, m, d, y, hStr, min, ampm] = dtMatch;
    let h = Number.parseInt(hStr, 10);
    if (ampm.toUpperCase() === "PM" && h !== 12) h += 12;
    if (ampm.toUpperCase() === "AM" && h === 12) h = 0;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}T${String(h).padStart(2, "0")}:${min}:00`;
  }

  // Fall back to date-only
  const dateOnly = parseDate(s);
  return dateOnly ? `${dateOnly}T00:00:00` : null;
}

// -- Phone parsing --

export function parsePhone(str: string | null | undefined): string | null {
  if (!str) return null;
  const digits = str.replace(/\D/g, "");
  if (digits.length < 7) return null;
  // 10-digit US number
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  // 11-digit with country code
  if (digits.length === 11 && digits[0] === "1") {
    return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return str.trim(); // Return as-is if non-standard
}

// -- Emergency contact parsing --
// Free text like "Pat. mom. 555-201-4477" or "John 555-1234"

export function parseEmergencyContact(str: string | null | undefined): {
  name: string | null;
  phone: string | null;
} {
  if (!str || !str.trim()) return { name: null, phone: null };

  // Extract phone number pattern
  const phoneMatch = str.match(/(\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})/);
  const phone = phoneMatch ? parsePhone(phoneMatch[1]) : null;

  // Everything before the phone number (cleaned up) is the name
  let name: string | null = null;
  if (phoneMatch) {
    const before = str.slice(0, phoneMatch.index).trim();
    // Clean up separators like ". mom. "
    name = before.replace(/[.]+/g, " ").replace(/\s+/g, " ").trim() || null;
  } else {
    name = str.trim();
  }

  return { name, phone };
}

// -- Enum mappers --

const SERVICE_TYPE_MAP: Record<string, string> = {
  power: "power",
  generator: "power",
  electricity: "power",
  water: "water",
  "water delivery": "water",
  sanitation: "sanitation",
  "porta potties": "sanitation",
  portapotty: "sanitation",
  "porta potty": "sanitation",
  "waste removal": "waste",
  waste: "waste",
  trash: "waste",
  rental: "rental",
  rentals: "rental",
  equipment: "rental",
  food: "food",
  catering: "food",
  supplies: "supplies",
  entertainment: "entertainment",
  dj: "entertainment",
  music: "entertainment",
};

export function mapServiceType(category: string | null | undefined): string {
  if (!category) return "other";
  const lower = category.toLowerCase().trim();
  return SERVICE_TYPE_MAP[lower] || "other";
}

const SHELTER_TYPE_MAP: Record<string, string> = {
  shiftpod: "shiftpod",
  "shift pod": "shiftpod",
  tent: "tent",
  rv: "rv",
  "rv 30 amp": "rv",
  "rv 50 amp": "rv",
  van: "van",
  car: "car",
  truck: "truck",
  hexayurt: "hexayurt",
};

export function mapShelterType(type: string | null | undefined): string {
  if (!type) return "other";
  const lower = type.toLowerCase().trim();
  return SHELTER_TYPE_MAP[lower] || "other";
}

export function parseRvAmperage(type: string | null | undefined): number | null {
  if (!type) return null;
  if (type.includes("50")) return 50;
  if (type.includes("30")) return 30;
  return null;
}

// -- Inventory helpers --

const INVENTORY_CATEGORY_MAP: Record<string, string> = {
  infrastructure: "infrastructure",
  structure: "infrastructure",
  kitchen: "kitchen",
  cooking: "kitchen",
  power: "power",
  electrical: "power",
  water: "water",
  plumbing: "water",
  swag: "swag",
  gifts: "swag",
  tools: "tools",
  safety: "safety",
  "first aid": "safety",
  decor: "decor",
  decoration: "decor",
  lighting: "decor",
};

export function mapInventoryCategory(category: string | null | undefined): string {
  if (!category) return "other";
  const lower = category.toLowerCase().trim();
  return INVENTORY_CATEGORY_MAP[lower] || "other";
}

// Parse quantity from strings like "24 ea", "12", "1 box"
export function parseQuantity(str: string | null | undefined): number {
  if (!str) return 0;
  const match = str.toString().match(/^(\d+)/);
  return match ? Number.parseInt(match[1], 10) : 0;
}

// -- Stats tracking --

export interface ImportStats {
  created: number;
  updated: number;
  skipped: number;
  errors: number;
}

export function newStats(): ImportStats {
  return { created: 0, updated: 0, skipped: 0, errors: 0 };
}

export function printStats(_label: string, _stats: ImportStats): void {
  // Optional logging hook; no-op by default.
}
