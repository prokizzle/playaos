/**
 * Regenerates and checks docs/plans/canonical-event-consumer-inventory.tsv.
 *
 * Discovery reproduces the lexical rules in docs/plans/canonical-event-migration-inventory.md
 * (verified to reproduce the original 2,339-row manifest byte-for-byte at `abf78383c`), then
 * classifies every row with a disposition, owner and reason so the inventory can be closed
 * (Beads `playa-0i3qp.11.5`).
 *
 * Run:
 *   pnpm tsx scripts/canonical-event-consumer-inventory.ts                    # rewrite the TSV
 *   pnpm tsx scripts/canonical-event-consumer-inventory.ts --check            # verify only, exit 1 on errors
 *   pnpm tsx scripts/canonical-event-consumer-inventory.ts --explain [path…]  # print live signals + line numbers
 *
 * Merge-friendly format (Beads `playa-0i3qp.11.24`):
 *   The committed TSV holds one row per file, sorted by path, with only stable columns:
 *   path, surface, kind, disposition, owner, reason. A row changes only when a file is added,
 *   removed or reclassified, so two PRs in different areas touch different lines and git merges
 *   them. Signals and matching line numbers shift on almost any edit and `--check` never reads
 *   them, so they are computed at scan time and never committed; `--explain` prints them.
 *   An old 8-column file (with signals/match_lines) still parses.
 *
 *   `.gitattributes` merges this file with git's union driver, so git keeps both sides of a
 *   conflicting hunk instead of stopping. A wrong union (a path twice, rows out of order, a stale
 *   row) fails `--check`; fix it by regenerating, never by hand. On a TSV conflict without the
 *   driver: take either side, `git add -N` new files, regenerate, then `--check`.
 */

import {
  activeYearReaderReason,
  CLOSED_OWNERS,
  OPEN_OWNERS,
  REVIEWED_EXCEPTIONS,
} from "./lib/canonical-event-inventory-exceptions";
import { OWNER_RULES, type OwnerRule } from "./lib/canonical-event-inventory-owners";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export { CLOSED_OWNERS, OPEN_OWNERS, OWNER_RULES, type OwnerRule, REVIEWED_EXCEPTIONS };

export const INVENTORY_PATH = "docs/plans/canonical-event-consumer-inventory.tsv";
export const SCHEMA_INVENTORY_PATH = "docs/plans/canonical-event-schema-inventory.tsv";

export const SIGNALS = ["legacy-operating-context", "year-contract", "affected-domain", "event-context"] as const;
export type Signal = (typeof SIGNALS)[number];

export const DISPOSITIONS = [
  "removed",
  "migrated",
  "not-annual",
  "reviewed-exception",
  "legacy-backend",
  "annual-exception",
  "external-id",
  "historical",
  "owned",
  "unclassified",
] as const;
export type DispositionKind = (typeof DISPOSITIONS)[number];

export type Kind = "source-candidate" | "tests";

/** Signal (1): legacy camp/member/work-weekend tables and active-year/rollover/date-bound helpers. */
export const LEGACY_CONTEXT_WORDS: ReadonlySet<string> = new Set([
  "memberCampYears",
  "member_camp_years",
  "campYears",
  "camp_years",
  "summerCampEvents",
  "summer_camp_events",
  "summerCampRsvps",
  "summer_camp_rsvps",
  "getActiveYear",
  "getPlanningYear",
  "getPlanningYears",
  "upsertCampYear",
  "rollover_year",
  "org_event_bounds",
  "default_event_bounds",
]);

/** Signal (2): exact year words. */
export const YEAR_WORDS: ReadonlySet<string> = new Set([
  "year",
  "campYear",
  "camp_year",
  "acceptedYear",
  "accepted_year",
]);

/** Signal (4): exact operational/provider event-id words. */
export const EVENT_ID_WORDS: ReadonlySet<string> = new Set(["eventId", "event_id", "googleEventId", "providerEventId"]);

/**
 * Signal (3) uses the exported schema symbols whose schema-inventory identity class is
 * event-affected. These three classes keep their current, non-event identity.
 */
export const NON_EVENT_IDENTITY_CLASSES: ReadonlySet<string> = new Set([
  "retain-current-org-account-or-service-identity",
  "retain-non-tenant-personal-or-curated-scope",
  "retain-global-reference-or-sync-provenance",
]);

/**
 * Event-aware readers that mark a consumer as migrated once no legacy signal remains.
 * `getMemberRequestEventScope` is the member layout's form of `getRequestEventScope` (playa-0i3qp.11.124).
 */
const EVENT_AWARE_PATTERN =
  /\b(?:resolveEventScope|resolveRequestEventScope|getRequestEventContext|get(?:Member)?RequestEventScope|resolveRenderedEvent(?:Scope)?|resolveEventContextSelection|eventScopeQuery|eventScopeBody|requireEventParticipation|listEvent[A-Z]\w*|getEvent(?!Markers|Mock)[A-Z]\w*)\b/;

/**
 * Reasons an event-aware file is not yet migrated even with no legacy-context word: a
 * current-calendar-year fallback (ADR-132 forbids it), an annual `eq(table.year, …)` query
 * predicate left beside the event-keyed one, or an import/re-export of the active-year or
 * camp-years modules (a barrel that still exposes the annual readers). A plain `year: number`
 * parameter does not block: ADR-132 resolvers accept a year and resolve it to an event.
 */
/** SQL comparison operators a year predicate can use; `=>` (an arrow) never follows a year column here. */
const SQL_COMPARISON = String.raw`(?:<>|!=|>=|<=|=|>|<|\bIN\b|\bBETWEEN\b)`;
const SQL_SYMBOLIC_COMPARISON = "(?:<>|!=|>=|<=|=|>|<)";

export const MIGRATION_BLOCKERS: readonly { name: MigrationBlocker; pattern: RegExp; unlessLine?: RegExp }[] = [
  { name: "clock-year", pattern: /\bnew Date\(\s*\)\s*\.\s*get(?:UTC)?FullYear\s*\(/ },
  // Any drizzle comparison on a year column: eq, ne, gt/gte/lt/lte, inArray/notInArray, between.
  {
    name: "year-predicate",
    pattern: /\b(?:eq|ne|gte?|lte?|inArray|notInArray|between|notBetween)\(\s*[\w.]+\.(?:year|campYear|camp_year)\s*,/,
  },
  // A year predicate in SQL text, a tagged sql`` template or a raw string: `dp.year = ${year}`,
  // `"year" = $1` (or `$10`), `year IN (${…})`, `year = ANY(${…})`, `year >= ${…}`, `year BETWEEN ${…}`.
  // `${` and `$1` occur only inside SQL text, so a TypeScript assignment (`const year = 1`) never
  // matches; a URL query (`?year=${y}`) is skipped. A line that also says `event_id IS NULL` is a
  // guarded annual arm, not a blocker.
  {
    name: "sql-year-predicate",
    pattern: new RegExp(
      `(?<![?&\\w])(?:\\.|")?(?:year|camp_year)"?\\s*${SQL_COMPARISON}\\s*(?:ANY\\s*)?\\(?\\s*(?:\\$\\{|\\$\\d+)`,
      "i",
    ),
    unlessLine: /event_id"?\s+IS\s+NULL/i,
  },
  // The same predicate with an interpolated drizzle column on either side of the comparison:
  // sql`${view.year} = ${scope.year}`, sql`${t.year} IN ${…}`, sql`${t.col} >= ${scope.year}`.
  // On the value side only symbolic operators count: prose such as `must fall in ${scope.year}`
  // in an error message is not SQL, nor is a URL query parameter (`?year=${scope.year}`), which the
  // pattern above already skips with its `[?&]` lookbehind.
  {
    name: "sql-year-predicate",
    pattern: new RegExp(
      `\\$\\{\\s*[\\w.]+\\.(?:year|campYear|camp_year)\\s*\\}\\s*${SQL_COMPARISON}|(?<![?&]\\w+)${SQL_SYMBOLIC_COMPARISON}\\s*(?:ANY\\s*)?\\(?\\s*\\$\\{\\s*[\\w.]+\\.(?:year|campYear|camp_year)\\s*\\}`,
      "i",
    ),
    unlessLine: /event_id"?\s+IS\s+NULL/i,
  },
  // The schema module `schema/camp-years` holds tables (important_dates among them), not the readers.
  {
    name: "legacy-module",
    pattern: /\bfrom\s+["'](?![^"']*schema\/camp-years)[^"']*(?:active-year|camp-years?|camp-year-lifecycle-reads)["']/,
  },
];
export type MigrationBlocker = "clock-year" | "year-predicate" | "sql-year-predicate" | "legacy-module";

/** Whether `code` carries the blocker: some line matches its pattern and not its `unlessLine` guard. */
function hasBlocker(blocker: (typeof MIGRATION_BLOCKERS)[number], code: string): boolean {
  const { pattern, unlessLine } = blocker;
  if (!unlessLine) return pattern.test(code);
  return code.split("\n").some((line) => pattern.test(line) && !unlessLine.test(line));
}

/** Drop line and block comments so a reader named only in a comment does not count. */
export function stripComments(content: string): string {
  return content.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

/** Event IDs owned by an external system: Google Calendar, a payment provider, the BM catalog. */
const EXTERNAL_EVENT_ID_LINE =
  /\b(?:googleEventId|google_event_id|providerEventId|provider_event_id|bmEvents|bm_events|bmEventId|bm_event_id)\b/;

/** Paths whose `eventId`/`event_id` is an outbound webhook delivery or an upstream reference ID. */
const EXTERNAL_EVENT_ID_PATH =
  /(?:outbound-webhook|webhook-deliver|\/webhooks?\/|google-calendar|calendar-sync|\/bm-|burning-man|\/bm\/)/;

/** Files that implement this inventory; they name every signal word, so they would list themselves. */
const SELF_PATHS: ReadonlySet<string> = new Set([
  "scripts/canonical-event-consumer-inventory.ts",
  "scripts/canonical-event-consumer-inventory.test.ts",
  "scripts/lib/canonical-event-inventory-owners.ts",
  "scripts/lib/canonical-event-inventory-exceptions.ts",
  "scripts/lib/canonical-event-inventory-reviewed.ts",
  "scripts/lib/active-year-readers.ts",
  "src/__tests__/canonical-event-consumer-inventory.test.ts",
]);

const SCAN_ROOTS = ["apps/", "packages/", "services/", "src/", "scripts/", "e2e/", "supabase/"];

export interface FileScan {
  path: string;
  surface: string;
  kind: Kind;
  signals: Partial<Record<Signal, number[]>>;
  /** Calls the shared event resolver or an event-keyed query. */
  eventAware: boolean;
  /**
   * Every event-context line names an external (provider, calendar, catalog) event id, or the
   * path is a webhook/calendar/catalog module with no event-affected table reference.
   */
  externalEventIdOnly: boolean;
  /** Annual or clock-year patterns that keep an event-aware file from counting as migrated. */
  migrationBlockers?: MigrationBlocker[];
  /** A legacy-context word outside comments (a word only in a comment does not make a file annual). */
  legacyInCode?: boolean;
  /** An integration fixture that seeds the annual mirror through withLegacyAnnualSeed. */
  seedsAnnualMirror?: boolean;
}

export interface InventoryRow {
  path: string;
  surface: string;
  kind: Kind;
  disposition: string;
  owner: string;
  reason: string;
}

export interface Classification {
  disposition: string;
  owner: string;
  reason: string;
}

export function isCandidatePath(path: string): boolean {
  if (SELF_PATHS.has(path)) return false;
  if (!SCAN_ROOTS.some((root) => path.startsWith(root))) return false;
  if (!/\.(?:ts|tsx|sql)$/.test(path)) return false;
  return !/(?:^|\/)(?:migrations|node_modules|dist)\//.test(path);
}

export function kindOf(path: string): Kind {
  if (/\.(?:test|spec)\.tsx?$/.test(path)) return "tests";
  if (path.startsWith("e2e/")) return "tests";
  if (/\.test-(?:harness|helpers?|fixtures?)\.tsx?$/.test(path)) return "tests";
  return /(?:^|\/)(?:__tests__|test)\//.test(path) ? "tests" : "source-candidate";
}

export function surfaceOf(path: string): string {
  const parts = path.split("/");
  return ["apps", "packages", "services"].includes(parts[0] ?? "") ? parts.slice(0, 2).join("/") : (parts[0] ?? "");
}

const WORD = /[A-Za-z_][A-Za-z0-9_]*/g;

/** Scan one file's source. Returns null when no signal matches. */
export function scanSource(path: string, content: string, affectedSymbols: ReadonlySet<string>): FileScan | null {
  const signals: Partial<Record<Signal, number[]>> = {};
  const add = (signal: Signal, line: number) => {
    signals[signal] = [...(signals[signal] ?? []), line];
  };
  let externalOnly = true;
  content.split("\n").forEach((text, index) => {
    const words = new Set(text.match(WORD) ?? []);
    const has = (set: ReadonlySet<string>) => [...words].some((word) => set.has(word));
    const line = index + 1;
    if (has(LEGACY_CONTEXT_WORDS)) add("legacy-operating-context", line);
    if (has(YEAR_WORDS)) add("year-contract", line);
    if (has(affectedSymbols)) add("affected-domain", line);
    if (has(EVENT_ID_WORDS)) {
      add("event-context", line);
      if (!EXTERNAL_EVENT_ID_LINE.test(text)) externalOnly = false;
    }
  });
  if (Object.keys(signals).length === 0) return null;
  const code = stripComments(content);
  return {
    path,
    surface: surfaceOf(path),
    kind: kindOf(path),
    signals,
    eventAware: EVENT_AWARE_PATTERN.test(code),
    // Provider/calendar ids or a webhook/calendar path are enough only when the file touches no
    // event-affected table; otherwise the domain work still needs an owner.
    externalEventIdOnly:
      Boolean(signals["event-context"]) &&
      !signals["affected-domain"] &&
      (externalOnly || EXTERNAL_EVENT_ID_PATH.test(path)),
    migrationBlockers: [
      ...new Set(MIGRATION_BLOCKERS.filter((blocker) => hasBlocker(blocker, code)).map((b) => b.name)),
    ],
    legacyInCode: (code.match(WORD) ?? []).some((word) => LEGACY_CONTEXT_WORDS.has(word)),
    seedsAnnualMirror: /\bwithLegacyAnnualSeed\b/.test(code),
  };
}

export function formatSignals(scan: FileScan): { signals: string; matchLines: string } {
  const present = SIGNALS.filter((signal) => signals(scan, signal).length > 0);
  return {
    signals: present.join(","),
    matchLines: present.map((signal) => `${signal}:${signals(scan, signal).join(",")}`).join(";"),
  };
}

function signals(scan: FileScan, signal: Signal): number[] {
  return scan.signals[signal] ?? [];
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

const OWNER_PREFIX = "owned:";

/** ADR-132 annual-only surfaces: bookkeeping years/close/rollover, inventory, photo export, BM catalog, personal packing, directory yearsAttended. */
export const ANNUAL_EXCEPTION_RULES: readonly { pattern: RegExp; reason: string }[] = [
  {
    pattern: /bookkeeping\/(?:years|close|rollover)|close-year|rollover/,
    reason: "ADR-132 annual-only: bookkeeping years list, close-year and rollover lifecycle",
  },
  { pattern: /(?:^|\/)inventory(?:[-/.]|$)/, reason: "ADR-132 annual-only: organization-owned inventory" },
  { pattern: /photo-export/, reason: "ADR-132 annual-only: member photo exports" },
  {
    pattern: /(?:^|\/)(?:bm|bm-[\w-]+|burning-man[\w-]*)(?:\/|\.)/,
    reason: "ADR-132 annual-only: Burning Man reference catalog (public dataset years)",
  },
  {
    pattern: /(?:^|\/)(?:personal-packing|packing-status|packing-placements)|playaos\/packing/,
    reason: "ADR-132 annual-only: personal packing season state",
  },
  { pattern: /directory-profile-card/, reason: "ADR-132 annual-only: directory yearsAttended" },
];

const HISTORICAL = /(?:^|\/)(?:supabase\/migrations|migrations)\/|^scripts\/backfill-/;
const LEGACY_BACKEND = /^apps\/wafflecamp\//;

/** Longest prefix first, so the first match is the most specific owner. */
const OWNER_RULES_BY_SPECIFICITY: readonly OwnerRule[] = [...OWNER_RULES].sort(
  (a, b) => b.prefix.length - a.prefix.length,
);

export function ownerFor(path: string): OwnerRule | undefined {
  return OWNER_RULES_BY_SPECIFICITY.find((rule) => path.startsWith(rule.prefix));
}

/**
 * Classify a discovered file, or a baseline row whose file no longer matches (`scan` null).
 * `reviewed` is the reviewed-exception map; the stale-entry check passes an empty one to judge a
 * listed file on its own signals.
 */
export function classify(
  path: string,
  scan: FileScan | null,
  reviewed: ReadonlyMap<string, string> = REVIEWED_EXCEPTIONS,
): Classification {
  if (!scan)
    return { disposition: "removed", owner: "-", reason: "file deleted or no longer matches a discovery signal" };
  if (HISTORICAL.test(path)) {
    return {
      disposition: "historical",
      owner: "ADR-128",
      reason: "historical migration/backfill; never edited to implement the cutover",
    };
  }
  if (LEGACY_BACKEND.test(path)) {
    return {
      disposition: "legacy-backend",
      owner: "ADR-103",
      reason: "waffles-admin legacy backend behind the ADR-103 backend guard",
    };
  }
  const rule = ownerFor(path);
  const openOwned: Classification | undefined =
    rule && !CLOSED_OWNERS.has(rule.owner)
      ? { disposition: `${OWNER_PREFIX}${rule.owner}`, owner: rule.owner, reason: rule.reason }
      : undefined;
  // An active-year reader is reviewed through its ratchet entry, whatever else it matches.
  const activeYear = activeYearReaderReason(path);
  if (activeYear) return openOwned ?? { disposition: "reviewed-exception", owner: "ADR-132", reason: activeYear };
  const legacy = signals(scan, "legacy-operating-context").length > 0;
  if (scan.eventAware && !legacy && (scan.migrationBlockers ?? []).length === 0) {
    return {
      disposition: "migrated",
      owner: "-",
      reason: "uses the event resolver or event-keyed queries; no legacy-context, clock-year or annual reader left",
    };
  }
  const annual = ANNUAL_EXCEPTION_RULES.find((rule) => rule.pattern.test(path));
  if (annual) return { disposition: "annual-exception", owner: "ADR-132", reason: annual.reason };
  const yearish = legacy || signals(scan, "year-contract").length > 0;
  if (scan.externalEventIdOnly && !yearish) {
    return {
      disposition: "external-id",
      owner: "ADR-128",
      reason: "event id is a provider, calendar, catalog or webhook delivery id, not a tenant event",
    };
  }
  return openOwned ?? classifyUnowned(path, scan, reviewed);
}

/** A file with no open owner: not annual, a reviewed exception, or unclassified (playa-0i3qp.11.5.11). */
function classifyUnowned(path: string, scan: FileScan, reviewed: ReadonlyMap<string, string>): Classification {
  const reason = reviewed.get(path);
  if (reason) return { disposition: "reviewed-exception", owner: "ADR-132", reason };
  // `legacyInCode` is absent on a hand-built scan: fall back to the raw legacy signal.
  const legacy = scan.legacyInCode ?? signals(scan, "legacy-operating-context").length > 0;
  if (!legacy && (scan.migrationBlockers ?? []).length === 0) {
    return {
      disposition: "not-annual",
      owner: "-",
      reason: "no legacy-context word, year predicate, clock year or active-year/camp-years import",
    };
  }
  return { disposition: "unclassified", owner: "-", reason: "" };
}

/** What a test's classification can lean on: every scan by path, and every tracked file. */
export interface ClassifyContext {
  scans: ReadonlyMap<string, FileScan>;
  tracked: ReadonlySet<string>;
}

export function classifyContext(scans: readonly FileScan[], tracked?: ReadonlySet<string>): ClassifyContext {
  return {
    scans: new Map(scans.map((scan) => [scan.path, scan])),
    tracked: tracked ?? new Set(scans.map((s) => s.path)),
  };
}

/** The source file a test covers: `x.test.ts`, `x.<variant>.test.ts` or `__tests__/x.test.ts` → `x.ts(x)`. */
export function subjectOf(testPath: string, tracked: ReadonlySet<string>): string | undefined {
  const stem = testPath
    .replace(/\.(?:test|spec)\.tsx?$/, "")
    .replace(/(?:^|\/)__tests__\//, (m) => m.replace("__tests__/", ""));
  const stems = [stem, stem.replace(/\.[\w-]+$/, "")];
  for (const candidate of stems.flatMap((base) => [`${base}.ts`, `${base}.tsx`])) {
    if (candidate !== testPath && tracked.has(candidate) && kindOf(candidate) === "source-candidate") return candidate;
  }
  return undefined;
}

/**
 * `classify`, plus two test rules for a test the base rules leave unclassified: it follows its
 * subject source file's disposition, or, with no subject, a withLegacyAnnualSeed fixture is a
 * reviewed exception (the seed is the sanctioned test writer of the annual mirror).
 */
export function classifyWith(path: string, scan: FileScan | null, context: ClassifyContext): Classification {
  const base = classify(path, scan);
  if (scan?.kind !== "tests" || base.disposition !== "unclassified") return base;
  const subject = subjectOf(path, context.tracked);
  if (subject) {
    const subjectScan = context.scans.get(subject);
    const followed = subjectScan
      ? classify(subject, subjectScan)
      : { disposition: "not-annual", owner: "-", reason: "subject has no discovery signal" };
    if (followed.disposition !== "unclassified") {
      return { disposition: followed.disposition, owner: followed.owner, reason: `follows its subject ${subject}` };
    }
    return base;
  }
  if (scan.seedsAnnualMirror) {
    return {
      disposition: "reviewed-exception",
      owner: "ADR-132",
      reason: "integration fixture seeds the annual compatibility mirror through withLegacyAnnualSeed",
    };
  }
  return base;
}

/** A stored disposition that is known and not `unclassified` (those rows already fail on their own). */
function isClassified(disposition: string): boolean {
  const kind = dispositionKind(disposition);
  return kind !== undefined && kind !== "unclassified";
}

export function dispositionKind(disposition: string): DispositionKind | undefined {
  const kind = disposition.startsWith(OWNER_PREFIX) ? "owned" : disposition;
  return (DISPOSITIONS as readonly string[]).includes(kind) ? (kind as DispositionKind) : undefined;
}

// ---------------------------------------------------------------------------
// TSV
// ---------------------------------------------------------------------------

/** Stable columns only: see "Merge-friendly format" in the header. Never add scan-time data here. */
export const HEADER = ["path", "surface", "kind", "disposition", "owner", "reason"] as const;

/**
 * Discovery columns every inventory has; disposition/owner/reason are optional for a legacy
 * manifest. Extra columns (the old signals/match_lines) are ignored.
 */
const REQUIRED_INVENTORY_COLUMNS = ["path", "surface", "kind"] as const;

/** Map each header name to its column index, failing when a required column is missing. */
export function columnIndex(header: string, required: readonly string[], source: string): Map<string, number> {
  const index = new Map(header.split("\t").map((name, position) => [name.trim(), position] as const));
  const missing = required.filter((name) => !index.has(name));
  if (missing.length > 0) throw new Error(`${source}: header is missing column(s) ${missing.join(", ")}`);
  return index;
}

export function parseInventory(tsv: string): InventoryRow[] {
  const [header, ...lines] = tsv.split("\n").filter((line) => line.length > 0);
  const columns = columnIndex(header ?? "", REQUIRED_INVENTORY_COLUMNS, INVENTORY_PATH);
  return lines.map((line) => {
    const cells = line.split("\t");
    const cell = (name: string) => {
      const position = columns.get(name);
      return position === undefined ? "" : (cells[position] ?? "");
    };
    return {
      path: cell("path"),
      surface: cell("surface"),
      kind: cell("kind") as Kind,
      disposition: cell("disposition"),
      owner: cell("owner"),
      reason: cell("reason"),
    };
  });
}

export function serializeInventory(rows: readonly InventoryRow[]): string {
  const body = rows.map((row) => [row.path, row.surface, row.kind, row.disposition, row.owner, row.reason].join("\t"));
  return `${[HEADER.join("\t"), ...body].join("\n")}\n`;
}

export function rowFromScan(scan: FileScan, context: ClassifyContext = classifyContext([scan])): InventoryRow {
  return { path: scan.path, surface: scan.surface, kind: scan.kind, ...classifyWith(scan.path, scan, context) };
}

/** `--explain`: the scan-time signals and matching line numbers the TSV no longer stores. */
export function explainScans(scans: readonly FileScan[], paths: readonly string[]): string[] {
  const wanted = new Set(paths);
  return scans
    .filter((scan) => wanted.size === 0 || wanted.has(scan.path))
    .map((scan) => {
      const { signals: signalList, matchLines } = formatSignals(scan);
      return [scan.path, signalList, matchLines].join("\t");
    });
}

/** Merge current discovery with baseline rows; baseline paths that no longer match become `removed`. */
export function buildInventory(
  scans: readonly FileScan[],
  baseline: readonly InventoryRow[],
  tracked?: ReadonlySet<string>,
): InventoryRow[] {
  const context = classifyContext(scans, tracked);
  const found = new Map(scans.map((scan) => [scan.path, rowFromScan(scan, context)]));
  // Keyed by path, so a duplicated baseline row (a bad union merge) comes out once.
  const removed = new Map(
    baseline.filter((row) => !found.has(row.path)).map((row) => [row.path, { ...row, ...classify(row.path, null) }]),
  );
  return [...found.values(), ...removed.values()].sort(byPath);
}

function byPath(a: { path: string }, b: { path: string }): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/**
 * The TSV merges with git's union driver (`.gitattributes`), which keeps both sides of a
 * conflicting hunk. A row both sides changed then appears twice, and two rows both sides added
 * at the same spot can land out of order. Both fail here, so a bad union is red until regenerated.
 */
function rowOrderErrors(rows: readonly InventoryRow[]): string[] {
  const errors: string[] = [];
  for (const [index, row] of rows.entries()) {
    const previous = rows[index - 1];
    if (!previous) continue;
    if (previous.path === row.path) errors.push(`${row.path}: listed more than once; regenerate`);
    else if (byPath(previous, row) > 0) errors.push(`${row.path}: row is out of path order; regenerate`);
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Check
// ---------------------------------------------------------------------------

export interface CheckResult {
  errors: string[];
  warnings: string[];
}

/**
 * Hard failures: a discovered source candidate, or any file with a legacy camp_years/active-year
 * signal, has no row; a discovered source candidate classifies as unclassified, or its stored
 * disposition differs from what it classifies as now (a regression in an already-classified
 * file); a source-candidate row lacks a disposition or reason or is unclassified. A missing test
 * row with only weaker signals and stale rows are warnings, and match-line drift never fails.
 */
export function checkInventory(
  rows: readonly InventoryRow[],
  scans: readonly FileScan[],
  tracked?: ReadonlySet<string>,
): CheckResult {
  const context = classifyContext(scans, tracked);
  const errors: string[] = [];
  const warnings: string[] = [];
  const byPath = new Map(rows.map((row) => [row.path, row]));
  const discovered = new Set(scans.map((scan) => scan.path));
  // A file that classifies as unclassified is reported once, by the scan loop; the row loop skips it.
  const reportedUnclassified = new Set<string>();

  for (const scan of scans) {
    const hasLegacy = signals(scan, "legacy-operating-context").length > 0;
    const row = byPath.get(scan.path);
    if (!row) {
      const message = `${scan.path}: candidate (${formatSignals(scan).signals}) has no inventory row`;
      if (hasLegacy || scan.kind === "source-candidate") errors.push(message);
      else warnings.push(message);
    }
    const current = classifyWith(scan.path, scan, context).disposition;
    if (current === "unclassified") {
      reportedUnclassified.add(scan.path);
      errors.push(`${scan.path}: ${scan.kind === "tests" ? "test" : "source candidate"} matches no disposition rule`);
      continue;
    }
    if (scan.kind !== "source-candidate") continue;
    if (row && isClassified(row.disposition) && row.disposition !== current) {
      errors.push(`${scan.path}: row says "${row.disposition}" but the file now classifies as "${current}"`);
    }
  }

  for (const row of rows) {
    if (row.kind === "source-candidate") {
      if (!row.disposition || !row.reason) errors.push(`${row.path}: source-candidate row lacks disposition or reason`);
      else if (!dispositionKind(row.disposition)) errors.push(`${row.path}: unknown disposition "${row.disposition}"`);
    }
    const unclassifiedRow = dispositionKind(row.disposition) === "unclassified";
    if (unclassifiedRow && !reportedUnclassified.has(row.path)) errors.push(`${row.path}: row is unclassified`);
    if (CLOSED_OWNERS.has(row.owner)) errors.push(`${row.path}: owned by closed bead ${row.owner}`);
    if (!discovered.has(row.path) && row.disposition !== "removed") {
      warnings.push(`${row.path}: no longer matches discovery; regenerate to mark it removed`);
    }
  }
  errors.push(...rowOrderErrors(rows));
  const stale = staleReviewedExceptions(scans, tracked);
  errors.push(...stale.errors);
  warnings.push(...stale.warnings);
  return { errors, warnings };
}

/**
 * A REVIEWED_EXCEPTIONS entry must still be needed, so the map can only shrink. The file is judged
 * on its own signals, with the map left out: an entry is stale unless the file would otherwise be
 * unclassified (a file that dropped its last annual read classifies as not-annual or migrated,
 * and an open owner takes precedence anyway). With the repo's tracked files, an entry that is no
 * longer discovered is stale too; a hand-built scan set (unit tests) checks only the entries it
 * scanned.
 *
 * An entry under an app this checkout does not have at all (a camp consumer app, which the public
 * repository leaves out) is a warning, not an error: the entry is still right where the app exists.
 */
const NO_REVIEWED_EXCEPTIONS: ReadonlyMap<string, string> = new Map();

function absentAppDir(path: string, tracked: ReadonlySet<string>): string | undefined {
  const appDir = /^apps\/[^/]+\//.exec(path)?.[0];
  if (!appDir) return undefined;
  for (const file of tracked) if (file.startsWith(appDir)) return undefined;
  return appDir;
}

function staleReviewedExceptions(scans: readonly FileScan[], tracked?: ReadonlySet<string>): CheckResult {
  const byPath = new Map(scans.map((scan) => [scan.path, scan]));
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const path of REVIEWED_EXCEPTIONS.keys()) {
    const scan = byPath.get(path);
    if (scan ? classify(path, scan, NO_REVIEWED_EXCEPTIONS).disposition === "unclassified" : !tracked) continue;
    const absentApp = !scan && tracked ? absentAppDir(path, tracked) : undefined;
    if (absentApp) {
      warnings.push(`${path}: REVIEWED_EXCEPTIONS entry is for ${absentApp}, which this checkout does not have`);
      continue;
    }
    errors.push(
      !scan && !tracked?.has(path)
        ? `${path}: REVIEWED_EXCEPTIONS entry points to a missing or untracked file; drop it`
        : `${path}: REVIEWED_EXCEPTIONS entry is not needed (the file classifies without it); drop it`,
    );
  }
  return { errors, warnings };
}

// ---------------------------------------------------------------------------
// Repository IO
// ---------------------------------------------------------------------------

export function repoRoot(): string {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
}

export function loadAffectedSymbols(root: string): Set<string> {
  const [header, ...rows] = readFileSync(join(root, SCHEMA_INVENTORY_PATH), "utf8").split("\n");
  const columns = columnIndex(header ?? "", ["symbol", "identity_class"], SCHEMA_INVENTORY_PATH);
  const symbolAt = columns.get("symbol") ?? -1;
  const classAt = columns.get("identity_class") ?? -1;
  const symbols = new Set<string>();
  for (const line of rows) {
    const cells = line.split("\t");
    const symbol = cells[symbolAt];
    const identityClass = cells[classAt];
    if (symbol && identityClass && !NON_EVENT_IDENTITY_CLASSES.has(identityClass)) symbols.add(symbol);
  }
  return symbols;
}

/** Every tracked path; a test's subject may have no discovery signal of its own. */
export function trackedFiles(root: string): Set<string> {
  return new Set(
    execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\0")
      .filter((path) => path.length > 0),
  );
}

/** `tracked` is the repo's tracked paths; a caller that also needs them lists them once and passes them in. */
export function discover(root: string, tracked: ReadonlySet<string> = trackedFiles(root)): FileScan[] {
  const symbols = loadAffectedSymbols(root);
  const files = [...tracked].filter(isCandidatePath);
  const scans: FileScan[] = [];
  for (const path of files) {
    let content: string;
    try {
      content = readFileSync(join(root, path), "utf8");
    } catch {
      continue; // tracked but deleted in the working tree
    }
    const scan = scanSource(path, content, symbols);
    if (scan) scans.push(scan);
  }
  return scans;
}

export function summarize(rows: readonly InventoryRow[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const key = `${row.kind}:${dispositionKind(row.disposition) ?? row.disposition}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** CLI output; the only console use in this script. */
function report(stream: "log" | "warn" | "error", message: string): void {
  // biome-ignore lint/suspicious/noConsole: CLI script output
  console[stream](message);
}

function main(argv: readonly string[]): number {
  const root = repoRoot();
  const tsvPath = join(root, INVENTORY_PATH);
  const current = parseInventory(readFileSync(tsvPath, "utf8"));
  const tracked = trackedFiles(root);
  const scans = discover(root, tracked);

  if (argv.includes("--explain")) {
    const paths = argv.filter((arg) => !arg.startsWith("--"));
    for (const line of explainScans(scans, paths)) report("log", line);
    return 0;
  }

  if (argv.includes("--check")) {
    const { errors, warnings } = checkInventory(current, scans, tracked);
    for (const warning of warnings) report("warn", `warn: ${warning}`);
    for (const error of errors) report("error", `error: ${error}`);
    report(
      "log",
      `${current.length} rows, ${scans.length} discovered, ${errors.length} errors, ${warnings.length} warnings`,
    );
    if (errors.length > 0) report("error", "Regenerate with: pnpm tsx scripts/canonical-event-consumer-inventory.ts");
    return errors.length > 0 ? 1 : 0;
  }

  const rows = buildInventory(scans, current, tracked);
  writeFileSync(tsvPath, serializeInventory(rows));
  report("log", JSON.stringify({ rows: rows.length, ...summarize(rows) }, null, 2));
  return 0;
}

const isEntry =
  process.argv[1] &&
  resolve(process.argv[1]) ===
    resolve(dirname(fileURLToPath(import.meta.url)), "canonical-event-consumer-inventory.ts");
if (isEntry) process.exit(main(process.argv.slice(2)));
