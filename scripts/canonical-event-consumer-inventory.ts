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
 *   On a TSV conflict: take either side, `git add -N` new files, regenerate, then `--check`.
 */

import { OWNER_RULES, type OwnerRule } from "./lib/canonical-event-inventory-owners";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export { OWNER_RULES, type OwnerRule };

export const INVENTORY_PATH = "docs/plans/canonical-event-consumer-inventory.tsv";
export const SCHEMA_INVENTORY_PATH = "docs/plans/canonical-event-schema-inventory.tsv";

export const SIGNALS = ["legacy-operating-context", "year-contract", "affected-domain", "event-context"] as const;
export type Signal = (typeof SIGNALS)[number];

export const DISPOSITIONS = [
  "removed",
  "migrated",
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
  "getActiveCampYear",
  "getPlanningYear",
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

/** Event-aware readers that mark a consumer as migrated once no legacy signal remains. */
const EVENT_AWARE_PATTERN =
  /\b(?:resolveEventScope|resolveRequestEventScope|getRequestEventContext|getRequestEventScope|resolveRenderedEvent(?:Scope)?|resolveEventContextSelection|eventScopeQuery|eventScopeBody|requireEventParticipation|listEvent[A-Z]\w*|getEvent(?!Markers|Mock)[A-Z]\w*)\b/;

/**
 * Reasons an event-aware file is not yet migrated even with no legacy-context word: a
 * current-calendar-year fallback (ADR-132 forbids it), an annual `eq(table.year, …)` query
 * predicate left beside the event-keyed one, or an import/re-export of the active-year or
 * camp-years modules (a barrel that still exposes the annual readers). A plain `year: number`
 * parameter does not block: ADR-132 resolvers accept a year and resolve it to an event.
 */
export const MIGRATION_BLOCKERS: readonly { name: MigrationBlocker; pattern: RegExp }[] = [
  { name: "clock-year", pattern: /\bnew Date\(\s*\)\s*\.\s*get(?:UTC)?FullYear\s*\(/ },
  { name: "year-predicate", pattern: /\beq\(\s*[\w.]+\.(?:year|campYear|camp_year)\s*,/ },
  { name: "legacy-module", pattern: /\bfrom\s+["'][^"']*(?:active-year|camp-years?)["']/ },
];
export type MigrationBlocker = "clock-year" | "year-predicate" | "legacy-module";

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
    migrationBlockers: MIGRATION_BLOCKERS.filter((blocker) => blocker.pattern.test(code)).map((b) => b.name),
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

/** Classify a discovered file, or a baseline row whose file no longer matches (`scan` null). */
export function classify(path: string, scan: FileScan | null): Classification {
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
  const rule = ownerFor(path);
  if (rule) return { disposition: `${OWNER_PREFIX}${rule.owner}`, owner: rule.owner, reason: rule.reason };
  return { disposition: "unclassified", owner: "-", reason: "" };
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

export function rowFromScan(scan: FileScan): InventoryRow {
  return { path: scan.path, surface: scan.surface, kind: scan.kind, ...classify(scan.path, scan) };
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
export function buildInventory(scans: readonly FileScan[], baseline: readonly InventoryRow[]): InventoryRow[] {
  const found = new Map(scans.map((scan) => [scan.path, rowFromScan(scan)]));
  const removed = baseline
    .filter((row) => !found.has(row.path))
    .map((row) => ({ ...row, ...classify(row.path, null) }));
  return [...found.values(), ...removed].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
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
export function checkInventory(rows: readonly InventoryRow[], scans: readonly FileScan[]): CheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const byPath = new Map(rows.map((row) => [row.path, row]));
  const discovered = new Set(scans.map((scan) => scan.path));

  for (const scan of scans) {
    const hasLegacy = signals(scan, "legacy-operating-context").length > 0;
    const row = byPath.get(scan.path);
    if (!row) {
      const message = `${scan.path}: candidate (${formatSignals(scan).signals}) has no inventory row`;
      if (hasLegacy || scan.kind === "source-candidate") errors.push(message);
      else warnings.push(message);
    }
    if (scan.kind !== "source-candidate") continue;
    const current = classify(scan.path, scan).disposition;
    if (current === "unclassified") {
      errors.push(`${scan.path}: source candidate matches no disposition rule`);
    } else if (row && isClassified(row.disposition) && row.disposition !== current) {
      errors.push(`${scan.path}: row says "${row.disposition}" but the file now classifies as "${current}"`);
    }
  }

  for (const row of rows) {
    if (row.kind === "source-candidate") {
      if (!row.disposition || !row.reason) errors.push(`${row.path}: source-candidate row lacks disposition or reason`);
      else if (dispositionKind(row.disposition) === "unclassified") errors.push(`${row.path}: row is unclassified`);
      else if (!dispositionKind(row.disposition)) errors.push(`${row.path}: unknown disposition "${row.disposition}"`);
    }
    if (!discovered.has(row.path) && row.disposition !== "removed") {
      warnings.push(`${row.path}: no longer matches discovery; regenerate to mark it removed`);
    }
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

export function discover(root: string): FileScan[] {
  const symbols = loadAffectedSymbols(root);
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0")
    .filter(isCandidatePath);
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
  const scans = discover(root);

  if (argv.includes("--explain")) {
    const paths = argv.filter((arg) => !arg.startsWith("--"));
    for (const line of explainScans(scans, paths)) report("log", line);
    return 0;
  }

  if (argv.includes("--check")) {
    const { errors, warnings } = checkInventory(current, scans);
    for (const warning of warnings) report("warn", `warn: ${warning}`);
    for (const error of errors) report("error", `error: ${error}`);
    report(
      "log",
      `${current.length} rows, ${scans.length} discovered, ${errors.length} errors, ${warnings.length} warnings`,
    );
    if (errors.length > 0) report("error", "Regenerate with: pnpm tsx scripts/canonical-event-consumer-inventory.ts");
    return errors.length > 0 ? 1 : 0;
  }

  const rows = buildInventory(scans, current);
  writeFileSync(tsvPath, serializeInventory(rows));
  report("log", JSON.stringify({ rows: rows.length, ...summarize(rows) }, null, 2));
  return 0;
}

const isEntry =
  process.argv[1] &&
  resolve(process.argv[1]) ===
    resolve(dirname(fileURLToPath(import.meta.url)), "canonical-event-consumer-inventory.ts");
if (isEntry) process.exit(main(process.argv.slice(2)));
