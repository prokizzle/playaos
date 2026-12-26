// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";

import {
  checkInventory,
  discover,
  dispositionKind,
  type FileScan,
  INVENTORY_PATH,
  type InventoryRow,
  parseInventory,
  repoRoot,
  scanSource,
  trackedFiles,
} from "../../scripts/canonical-event-consumer-inventory";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Closes the canonical-event consumer inventory (Beads `playa-0i3qp.11.5`): every lexical
 * candidate in docs/plans/canonical-event-consumer-inventory.tsv carries a disposition, and a new
 * file that reads camp_years or the active year cannot land without a row.
 *
 * Fix a failure by regenerating: pnpm tsx scripts/canonical-event-consumer-inventory.ts
 * If a source file is unclassified, add an owner prefix or disposition rule to that script.
 */
describe("canonical-event consumer inventory", () => {
  let rows: InventoryRow[];
  let scans: FileScan[];
  let tracked: Set<string>;

  beforeAll(() => {
    const root = repoRoot();
    rows = parseInventory(readFileSync(join(root, INVENTORY_PATH), "utf8"));
    tracked = trackedFiles(root);
    scans = discover(root, tracked);
  }, 120_000);

  it("passes --check at the current revision", () => {
    expect(checkInventory(rows, scans, tracked).errors).toEqual([]);
  });

  it("gives every source-candidate row a disposition and a reason, none unclassified", () => {
    const sources = rows.filter((row) => row.kind === "source-candidate");
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.filter((row) => !row.disposition || !row.reason).map((row) => row.path)).toEqual([]);
    expect(sources.filter((row) => dispositionKind(row.disposition) !== row.disposition.split(":")[0])).toEqual([]);
    expect(sources.filter((row) => dispositionKind(row.disposition) === "unclassified")).toEqual([]);
  });

  it("fails when a new file with a camp_years/active-year signal has no row", () => {
    const newFile: FileScan = {
      path: "apps/portal/src/app/new-report/page.tsx",
      surface: "apps/portal",
      kind: "source-candidate",
      signals: { "legacy-operating-context": [3] },
      eventAware: false,
      externalEventIdOnly: false,
    };
    const { errors } = checkInventory(rows, [...scans, newFile], tracked);
    expect(errors).toEqual([expect.stringContaining(`${newFile.path}: candidate`)]);
  });

  it("fails when a new source candidate with any signal has no row", () => {
    const newFile: FileScan = {
      path: "packages/portal-data/src/new-domain/reader.ts",
      surface: "packages/portal-data",
      kind: "source-candidate",
      signals: { "year-contract": [7] },
      eventAware: false,
      externalEventIdOnly: false,
    };
    const { errors } = checkInventory(rows, [...scans, newFile], tracked);
    expect(errors).toEqual([expect.stringContaining(`${newFile.path}: candidate`)]);
  });

  it("fails when an already-classified file regresses to a different disposition", () => {
    // A row this checkout discovers: rows for a camp app the checkout lacks have no scan to regress.
    const discovered = new Set(scans.map((scan) => scan.path));
    const migrated = rows.find(
      (row) => row.kind === "source-candidate" && row.disposition === "migrated" && discovered.has(row.path),
    );
    expect(migrated).toBeDefined();
    const regressed = scans.map((scan) =>
      scan.path === migrated?.path ? { ...scan, signals: { ...scan.signals, "legacy-operating-context": [1] } } : scan,
    );
    expect(checkInventory(rows, regressed, tracked).errors).toEqual([
      expect.stringContaining(`${migrated?.path}: row says "migrated" but the file now classifies as`),
    ]);
  });

  it("fails when a row is unclassified", () => {
    const index = rows.findIndex((row) => row.kind === "source-candidate");
    const tampered = rows.map((row, i) => (i === index ? { ...row, disposition: "unclassified" } : row));
    expect(checkInventory(tampered, scans, tracked).errors).toEqual([`${rows[index]?.path}: row is unclassified`]);
  });
});

describe("event-aware readers", () => {
  // getMemberRequestEventScope is the member layout's form of getRequestEventScope (playa-0i3qp.11.124).
  it.each(["getRequestEventScope", "getMemberRequestEventScope"])("counts %s as event-aware", (reader) => {
    const scan = scanSource(
      "apps/portal/src/app/member/example/page.tsx",
      `const scope = await ${reader}(actor, "read_member_event");\nconst eventId = scope.event.id;\n`,
      new Set(),
    );
    expect(scan?.eventAware).toBe(true);
  });
});

describe("sql-year-predicate blocker", () => {
  const blockers = (code: string) =>
    scanSource("apps/portal/src/app/member/example/page.tsx", code, new Set())?.migrationBlockers ?? [];

  it("does not read a URL query parameter as a SQL year predicate (playa-0i3qp.11.124)", () => {
    const code = "const scope = await getRequestEventScope(actor);\nconst eventId = scope.event.id;\n";
    expect(blockers(`${code}redirect(\`/member/profile?year=\${scope.year}#bike\`);\n`)).not.toContain(
      "sql-year-predicate",
    );
    expect(blockers(`${code}redirect(\`/x?eventId=\${eventId}&year=\${scope.year}\`);\n`)).not.toContain(
      "sql-year-predicate",
    );
  });

  it("still flags an interpolated SQL year comparison", () => {
    const code = `const eventId = scope.event.id;\nconst where = sql\`\${t.col} = \${scope.year}\`;\n`;
    expect(blockers(code)).toContain("sql-year-predicate");
  });
});
