/**
 * Pure transform / generator / FK-resolver library for the migration field mapping (PLA-833).
 * These are the named units the {@link MappingPlan} references (SplitTransformId, GeneratorId) and
 * the validator (PLA-834) + execute engine (PLA-835) call. Framework-agnostic, side-effect-free
 * except the two generators (which use `crypto`), and individually unit-tested.
 */

import type { FkRemap, GeneratorId, SplitTransformId } from "./migration-mapping-types";

/**
 * Fail loudly on an unexpected value the type system thought impossible. The MappingPlan is
 * persisted/deserialized, so a bad enum from untyped config bypasses compile-time exhaustiveness;
 * this keeps the dispatch switches compiler-checked AND non-`undefined` at runtime.
 */
function assertNever(value: never): never {
  throw new Error(`Unexpected migration-transform value: ${String(value)}`);
}

// ── Splits (1 source column → N target columns) ─────────────────────────────

/**
 * Split a full name into `[first, last]` on the FIRST space — everything after the first space is
 * the last name (so "Mary Jane Watson" → ["Mary", "Jane Watson"]). A single token has an empty last
 * name. Heuristic: mishandles non-Western order / multi-word first names, so the map-fields UI
 * (PLA-832) exposes a manual override.
 */
export function splitNameOnFirstSpace(name: string): [string, string] {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return ["", ""];
  const space = trimmed.indexOf(" ");
  if (space === -1) return [trimmed, ""];
  return [trimmed.slice(0, space), trimmed.slice(space + 1).trim()];
}

/** A phone-like run (digits + separators), allowing a leading "(" for an area code like
 * "(555) 123-4567" so the open paren isn't orphaned into the name. We additionally require >= 7
 * *actual* digits below, so a mostly-separator run like "1-2-3-4" isn't mistaken for a phone. */
const PHONE_REGEX = /\+?\(?\d[\d\s().-]{5,}\d/;
const MIN_PHONE_DIGITS = 7;

function countDigits(s: string): number {
  return (s.match(/\d/g) ?? []).length;
}

/**
 * Best-effort parse of a free-form emergency-contact string into `{ name, relationship, phone }`.
 * Heuristic + lossy (00064 created the columns but never back-filled, so there is no reference
 * format): pulls a phone-like run, a parenthesized relationship, and treats the remainder as the
 * name. Empty fields where a part isn't found. The map-fields UI offers a manual override.
 */
export function parseEmergencyContact(raw: string): { name: string; relationship: string; phone: string } {
  let working = (raw ?? "").trim();
  if (!working) return { name: "", relationship: "", phone: "" };

  const phoneMatch = working.match(PHONE_REGEX);
  let phone = "";
  if (phoneMatch && countDigits(phoneMatch[0]) >= MIN_PHONE_DIGITS) {
    phone = phoneMatch[0].trim();
    working = working.replace(phoneMatch[0], " ");
  }

  const parenMatch = working.match(/\(([^)]+)\)/);
  const relationship = parenMatch ? parenMatch[1].trim() : "";
  if (parenMatch) working = working.replace(parenMatch[0], " ");

  // Strip separator punctuation (incl. a stray leading "+" left when a phone match started
  // mid-string) and collapse whitespace. Still lossy — an unparenthesized relationship is absorbed
  // into the name; the map-fields UI lets the operator correct it.
  const name = working
    .replace(/[-,;+()]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { name, relationship, phone };
}

/** Dispatch a named split transform to its target-column values (aligned with the mapping). */
export function applySplit(transform: SplitTransformId, value: string): string[] {
  switch (transform) {
    case "split_name_on_first_space":
      return splitNameOnFirstSpace(value);
    case "parse_emergency_contact": {
      const parsed = parseEmergencyContact(value);
      return [parsed.name, parsed.relationship, parsed.phone];
    }
    default:
      return assertNever(transform);
  }
}

// ── Generators (target columns with no source) ──────────────────────────────

/**
 * A referral-code candidate, matching the codebase convention (`crypto.randomUUID().slice(0, 8)`,
 * fits the `varchar(12)` column). `profiles.referral_code` is globally UNIQUE, so the execute
 * engine retries on a unique-constraint conflict — this only produces a fresh candidate.
 */
export function generateReferralCode(): string {
  return crypto.randomUUID().slice(0, 8);
}

/** A fresh UUID for target columns that need a generated id. */
export function generateUuid(): string {
  return crypto.randomUUID();
}

/** Dispatch a named generator. */
export function applyGenerator(generator: GeneratorId): string {
  switch (generator) {
    case "referral_code":
      return generateReferralCode();
    case "new_uuid":
      return generateUuid();
    default:
      return assertNever(generator);
  }
}

// ── FK remap (source member id → PlayaOS profile id) ────────────────────────

export type FkResolution = { kind: "value"; value: string | null } | { kind: "skip" };

/** A `fail` FK whose source value does not resolve: the runner's table errors on it. */
export class UnresolvedReferenceError extends Error {
  override name = "UnresolvedReferenceError";
}

/**
 * Resolve a source member-FK value to a PlayaOS `profiles.id` using the map-users lookup
 * (member id → profile id). Applies the per-FK `onUnresolved` policy when the member can't be
 * resolved (or the source value is empty): `set_null` → null, `skip_row` → skip the whole row,
 * `fail` → throw. Pure — the lookup is injected.
 */
export function resolveMemberFk(
  sourceMemberId: string | null | undefined,
  lookup: ReadonlyMap<string, string>,
  onUnresolved: FkRemap["onUnresolved"],
): FkResolution {
  // An empty/null source value is treated as "unresolved" (not "resolved to empty").
  const resolved = sourceMemberId ? lookup.get(sourceMemberId) : undefined;
  if (resolved !== undefined) return { kind: "value", value: resolved };
  switch (onUnresolved) {
    case "set_null":
      return { kind: "value", value: null };
    case "skip_row":
      return { kind: "skip" };
    case "fail":
      throw new UnresolvedReferenceError(`Could not resolve source reference "${sourceMemberId ?? ""}" to a target id`);
    default:
      return assertNever(onUnresolved);
  }
}

// ── Fan-out year derivation ─────────────────────────────────────────────────

function toYear(value: number | string | null | undefined): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^\d{4}$/.test(value.trim())) return Number(value.trim());
  return null;
}

/** COALESCE(year_joined, EXTRACT(YEAR FROM created_at)). Null when neither is usable. */
export function deriveFanoutYear(row: {
  year_joined?: number | string | null;
  created_at?: string | null;
}): number | null {
  const joined = toYear(row.year_joined);
  if (joined !== null) return joined;
  if (row.created_at) {
    const created = new Date(row.created_at);
    if (!Number.isNaN(created.getTime())) return created.getUTCFullYear();
  }
  return null;
}

/** WAF stored pre-shelter payer requests beside real assignments, without a camp year. */
export function isWafwPayerRequest(row: Record<string, unknown>): boolean {
  return (
    row.status === "pending" &&
    row.shelter_id == null &&
    typeof row.requested_payer_user_id === "string" &&
    row.requested_payer_user_id.length > 0
  );
}

/** A pending request must be assigned the operator's source/import camp year, never the server year. */
export function requirePayerRequestYear(value: unknown): number {
  const year =
    typeof value === "number" ? value : typeof value === "string" && /^\d{4}$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isInteger(year) || year < 2000 || year > 2100)
    throw new Error("Pending shelter payer requests require an explicit source/import camp year mapping");
  return year;
}
