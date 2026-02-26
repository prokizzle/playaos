/** A parsed import row ready for server-side validation and creation */
export interface ImportRow {
  name: string;
  email: string;
  phone?: string;
  playa_name?: string;
  year_joined?: string;
  attending_this_year?: boolean;
  role: string;
  status: string;
}

export interface ValidationResult {
  rowIndex: number;
  valid: boolean;
  error?: string;
  data: ImportRow;
}

/** Known CSV field names and their common aliases */
type KnownField = "name" | "email" | "phone" | "playa_name" | "year_joined" | "attending_this_year" | "role" | "status";

type ColumnMapping = Partial<Record<KnownField, number>>;

const COLUMN_ALIASES: Record<string, KnownField> = {
  name: "name",
  "full name": "name",
  full_name: "name",
  email: "email",
  "email address": "email",
  email_address: "email",
  phone: "phone",
  "phone number": "phone",
  phone_number: "phone",
  "playa name": "playa_name",
  playa_name: "playa_name",
  playa: "playa_name",
  "year joined": "year_joined",
  year_joined: "year_joined",
  year: "year_joined",
  attending_this_year: "attending_this_year",
  "attending this year": "attending_this_year",
  attending: "attending_this_year",
  role: "role",
  status: "status",
};

/**
 * Parse a CSV string into headers and rows.
 * Handles quoted fields (with commas inside quotes).
 */
export function parseCSV(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  if (lines.length === 0) return { headers: [], rows: [] };

  const parseLine = (line: string): string[] => {
    const fields: string[] = [];
    let current = "";
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++; // skip escaped quote
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === "," && !inQuotes) {
        fields.push(current.trim());
        current = "";
      } else {
        current += char;
      }
    }
    fields.push(current.trim());
    return fields;
  };

  const headers = parseLine(lines[0]);
  const rows = lines.slice(1).map(parseLine);

  return { headers, rows };
}

/**
 * Map CSV headers to known field indices using case-insensitive alias matching.
 * Unknown headers are silently ignored.
 */
export function mapColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};

  for (let i = 0; i < headers.length; i++) {
    const normalized = headers[i].toLowerCase().trim();
    const field = COLUMN_ALIASES[normalized];
    if (field && mapping[field] === undefined) {
      mapping[field] = i;
    }
  }

  return mapping;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validate parsed rows against the column mapping.
 * Checks: required fields (name, email), email format, in-batch duplicates.
 * Applies defaults: role="member", status="active".
 */
export function validateRows(rows: string[][], mapping: ColumnMapping): ValidationResult[] {
  const seenEmails = new Set<string>();

  return rows.map((row, rowIndex) => {
    const get = (field: KnownField): string => {
      const idx = mapping[field];
      return idx !== undefined ? (row[idx] ?? "").trim() : "";
    };

    const name = get("name");
    const email = get("email").toLowerCase();
    const phone = get("phone") || undefined;
    const playa_name = get("playa_name") || undefined;
    const year_joined = get("year_joined") || undefined;
    const attendingRaw = get("attending_this_year").toLowerCase();
    const attending_this_year = attendingRaw ? ["true", "yes", "1"].includes(attendingRaw) : undefined;
    const role = get("role") || "member";
    const status = get("status") || "active";

    const data: ImportRow = { name, email, phone, playa_name, year_joined, attending_this_year, role, status };

    if (!name) {
      return { rowIndex, valid: false, error: "Missing required field: name", data };
    }
    if (!email) {
      return { rowIndex, valid: false, error: "Missing required field: email", data };
    }
    if (!EMAIL_REGEX.test(email)) {
      return { rowIndex, valid: false, error: "Invalid email format", data };
    }
    if (seenEmails.has(email)) {
      return { rowIndex, valid: false, error: `Duplicate email in file: ${email}`, data };
    }

    seenEmails.add(email);
    return { rowIndex, valid: true, data };
  });
}
