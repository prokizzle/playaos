// lib/playaos/application-payload.ts
// Maps either an interest-form submission (camelCase, from app/form-state.ts
// via lib/email.ts's InterestApplication) or a SheetDB row (snake_case, from
// lib/sheetdb/read.ts) to ApplicationCreatePayload. Used by both:
//   - submitInterest in app/actions.ts (live form → PlayaOS mirror, Task 16b)
//   - backfillFromSheetdb in app/admin/applications/actions.ts (Task 16c)
//
// The input shape (`BrcApplicantInput`) is input-shape-agnostic: callers adapt
// their domain object to this shape at the boundary. Keeps this helper from
// growing N overloads as new sources appear.

import "server-only";
import type { ApplicationCreatePayload } from "@playaos/api-client";

// Common fields the BRC interest form collects. Strings throughout (no
// booleans) so SheetDB rows — which return everything as strings — map in
// without an additional coercion step. `bikeInterest` is "yes"/"" / "true"/""
// — anything truthy-by-presence counts as yes.
export type BrcApplicantInput = {
  name: string;
  playaName?: string;
  email: string;
  phone: string;
  city: string;
  burnYears: string; // "0" | "1-2" | "3-5" | "6-10" | "10+"
  pickleballLevel: string; // "never" | "beginner" | "3.0" | "3.5" | "4.0" | "4.5+"
  housing: string; // "own-rv" | "shared-rv" | "tent"
  bikeInterest: string; // "yes" | "" (or "true"/"false" from sheet)
  contribution: string;
  notes: string;
};

// Map BRC's `housing` enum onto PlayaOS's `shelter_type` enum. The BRC form
// asks a narrower question (3 options); PlayaOS's vocabulary is broader.
// - own-rv    → bringing_rv     (camper supplies the rig)
// - tent      → shiftpod_tent   (PlayaOS lumps all soft shelter under shiftpod)
// - shared-rv → joining_rv      (someone else's rig)
// Unknown / empty → "unsure" (legitimate PlayaOS value).
const HOUSING_TO_SHELTER: Record<string, ApplicationCreatePayload["shelter_type"]> = {
  "own-rv": "bringing_rv",
  tent: "shiftpod_tent",
  "shared-rv": "joining_rv",
};

// PlayaOS wants first_name / last_name split. BRC collects a single `name`
// field. Split on the first whitespace run — everything after is last_name.
// PlayaOS's application schema enforces last_name as a non-empty string
// (min 1), even though the api-client's TypeScript type is just `string`.
// Single-word names would otherwise yield last_name = "" and get rejected
// with a 400, so we fall back to a "-" placeholder (same pattern as the
// birthday / how_heard placeholders below).
const LAST_NAME_PLACEHOLDER = "-";
function splitName(full: string): { first_name: string; last_name: string } {
  const trimmed = full.trim();
  const idx = trimmed.search(/\s+/);
  if (idx === -1)
    return { first_name: trimmed, last_name: LAST_NAME_PLACEHOLDER };
  const last_name = trimmed.slice(idx).trim();
  return {
    first_name: trimmed.slice(0, idx),
    last_name: last_name || LAST_NAME_PLACEHOLDER,
  };
}

// "yes"-like inputs from either source. SheetDB columns are user-typed via
// the form so they round-trip as "yes" / ""; tolerate "true" too in case
// someone edits the sheet directly.
function isYes(v: string): boolean {
  const s = v.trim().toLowerCase();
  return s === "yes" || s === "true" || s === "y" || s === "1";
}

// BRC-specific fields that don't have a clean PlayaOS target get folded into
// `about_yourself` so triage reviewers still see them. Kept as a labeled
// block so it parses by eye in the admin UI.
function buildAboutYourself(i: BrcApplicantInput): string {
  const lines: string[] = [];
  if (i.playaName) lines.push(`Playa name: ${i.playaName}`);
  if (i.pickleballLevel) lines.push(`Pickleball skill: ${i.pickleballLevel}`);
  lines.push(`Bike interest: ${isYes(i.bikeInterest) ? "yes" : "no"}`);
  if (i.contribution) lines.push(`Contribution: ${i.contribution}`);
  if (i.notes) lines.push(`Notes: ${i.notes}`);
  return lines.join("\n");
}

export function buildApplicationPayload(
  i: BrcApplicantInput,
): ApplicationCreatePayload {
  const { first_name, last_name } = splitName(i.name);
  // burnYears: "0" → never been. Any other value (1-2, 3-5, 6-10, 10+) → yes.
  // Empty string (defensive) → no.
  const everBurned = i.burnYears !== "0" && i.burnYears !== "";

  return {
    acknowledged_expectations: true,
    first_name,
    last_name,
    email: i.email.toLowerCase().trim(),
    phone: i.phone,
    // BRC form doesn't collect birthday. PlayaOS requires a non-empty string,
    // so we send a far-past placeholder. Administrators can update the actual
    // birthday in PlayaOS's triage UI after the application is created.
    birthday: "1970-01-01",
    hometown: i.city,
    // BRC form doesn't collect how_heard. PlayaOS requires a non-empty string,
    // so we send a placeholder. Same pattern as birthday above.
    how_heard: "not_collected",
    burning_man_before: everBurned ? "yes" : "no",
    burning_man_years: everBurned ? i.burnYears : undefined,
    shelter_type: HOUSING_TO_SHELTER[i.housing] ?? "unsure",
    // BRC doesn't ask about tickets, build/strike availability, or the 10
    // principles ack on the v1 form. Defaults below are the most-neutral
    // values; a follow-up form revision should collect them properly.
    ticket_status: "unsure",
    build_available: false,
    strike_available: false,
    about_yourself: buildAboutYourself(i),
    agrees_to_principles: true,
  };
}
