// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  buildInventory,
  checkInventory,
  classify,
  explainScans,
  type FileScan,
  HEADER,
  INVENTORY_PATH,
  type InventoryRow,
  isCandidatePath,
  kindOf,
  ownerFor,
  parseInventory,
  rowFromScan,
  scanSource,
  serializeInventory,
  surfaceOf,
} from "./canonical-event-consumer-inventory";
import { OWNER_RULES } from "./lib/canonical-event-inventory-owners";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SYMBOLS = new Set(["shifts", "memberCampYears", "webhookLogs"]);

function scan(path: string, overrides: Partial<FileScan> = {}): FileScan {
  return {
    path,
    surface: surfaceOf(path),
    kind: kindOf(path),
    signals: { "affected-domain": [1] },
    eventAware: false,
    externalEventIdOnly: false,
    ...overrides,
  };
}

function row(path: string, overrides: Partial<InventoryRow> = {}): InventoryRow {
  return { ...rowFromScan(scan(path)), ...overrides };
}

describe("discovery", () => {
  it("scans tracked ts/tsx/sql under the audited roots and skips migrations, dist, node_modules and itself", () => {
    expect(isCandidatePath("apps/portal/src/app/page.tsx")).toBe(true);
    expect(isCandidatePath("apps/wafflecamp/supabase/seed.sql")).toBe(true);
    expect(isCandidatePath("supabase/migrations/20260101_x.sql")).toBe(false);
    expect(isCandidatePath("packages/db/dist/index.ts")).toBe(false);
    expect(isCandidatePath("apps/docs/page.mdx")).toBe(false);
    expect(isCandidatePath("docs/plans/x.ts")).toBe(false);
    expect(isCandidatePath("scripts/canonical-event-consumer-inventory.ts")).toBe(false);
  });

  it("classifies kind and surface like the original manifest", () => {
    expect(kindOf("apps/portal/src/a.test.tsx")).toBe("tests");
    expect(kindOf("e2e/fixtures/test-data.ts")).toBe("tests");
    expect(kindOf("src/test/setup.ts")).toBe("tests");
    expect(kindOf("packages/db/src/__tests__/x.ts")).toBe("tests");
    expect(kindOf("apps/wafflecamp/e2e/auth.setup.ts")).toBe("source-candidate");
    expect(surfaceOf("packages/db/src/x.ts")).toBe("packages/db");
    expect(surfaceOf("supabase/functions/x.ts")).toBe("supabase");
    expect(surfaceOf("src/app/page.tsx")).toBe("src");
  });

  it("records each signal on exact words only, with 1-based line numbers", () => {
    const content = [
      "const y = await getActiveYear(orgId);",
      "const yearly = 1; // year",
      "db.select().from(shifts);",
      "const eventId = row.id;",
      "const memberCampYearsCount = 0;",
    ].join("\n");
    const result = scanSource("apps/portal/src/x.ts", content, SYMBOLS);
    expect(result?.signals).toEqual({
      "legacy-operating-context": [1],
      "year-contract": [2],
      "affected-domain": [3],
      "event-context": [4],
    });
    expect(explainScans([result as FileScan], [])).toEqual([
      "apps/portal/src/x.ts\tlegacy-operating-context,year-contract,affected-domain,event-context\tlegacy-operating-context:1;year-contract:2;affected-domain:3;event-context:4",
    ]);
  });

  it("returns null when no signal matches", () => {
    expect(scanSource("src/x.ts", "const yearly = 1;", SYMBOLS)).toBeNull();
  });

  it("detects event-aware readers but not calendar markers or mocks", () => {
    expect(scanSource("src/x.ts", "await resolveEventScope(o, q); shifts", SYMBOLS)?.eventAware).toBe(true);
    expect(scanSource("src/x.ts", "await getRequestEventContext(a, b); shifts", SYMBOLS)?.eventAware).toBe(true);
    expect(scanSource("src/x.ts", "listEventDuesPayments(o, e); shifts", SYMBOLS)?.eventAware).toBe(true);
    // Server Actions re-authorize the rendered scope token with either resolver (playa-0i3qp.11.54).
    expect(scanSource("src/x.ts", "await resolveRenderedEvent(a, id, op); shifts", SYMBOLS)?.eventAware).toBe(true);
    expect(scanSource("src/x.ts", "await resolveRenderedEventScope(a, t, op); shifts", SYMBOLS)?.eventAware).toBe(true);
    expect(scanSource("src/x.ts", "getEventMarkers(dates); shifts", SYMBOLS)?.eventAware).toBe(false);
    expect(scanSource("src/x.ts", "getEventMock(); shifts", SYMBOLS)?.eventAware).toBe(false);
  });

  it("marks external event ids from provider/calendar words or webhook paths without domain tables", () => {
    const provider = scanSource("src/x.ts", "row.providerEventId = id;", SYMBOLS);
    expect(provider?.externalEventIdOnly).toBe(true);
    const mixed = scanSource("src/x.ts", "row.providerEventId = id;\nconst eventId = e.id;", SYMBOLS);
    expect(mixed?.externalEventIdOnly).toBe(false);
    const webhook = scanSource("supabase/functions/consumers/outbound-webhook.ts", "eventId: string;", SYMBOLS);
    expect(webhook?.externalEventIdOnly).toBe(true);
    const webhookWithDomain = scanSource("apps/portal/src/app/api/webhooks/x.ts", "eventId; shifts", SYMBOLS);
    expect(webhookWithDomain?.externalEventIdOnly).toBe(false);
  });

  it("does not mark provider/calendar ids external when the file also touches an event-affected table", () => {
    const content = "row.providerEventId = id;\ndb.select().from(shifts);";
    const result = scanSource("packages/portal-data/src/givebutter/webhook-activities.ts", content, SYMBOLS);
    expect(result?.externalEventIdOnly).toBe(false);
    const path = "apps/portal/src/app/api/webhooks/givebutter/route.ts";
    const routed = scanSource(path, "googleEventId; providerEventId;\nshifts", SYMBOLS);
    expect(classify(path, routed).disposition).not.toBe("external-id");
  });

  it("ignores an event-aware reader named only in a comment", () => {
    const content = "// TODO: switch to resolveEventScope\n/* getEventById */\nconst y = row.year;";
    expect(scanSource("src/x.ts", content, SYMBOLS)?.eventAware).toBe(false);
  });

  it("records clock-year, annual year predicates and legacy-module imports as migration blockers", () => {
    const blockers = (content: string) => scanSource("src/x.ts", `resolveEventScope(o, q);\n${content}`, SYMBOLS);
    expect(blockers("const year = start ?? new Date().getFullYear();")?.migrationBlockers).toEqual(["clock-year"]);
    expect(blockers("const year = new Date().getUTCFullYear();")?.migrationBlockers).toEqual(["clock-year"]);
    expect(blockers("const year = new Date(row.date).getFullYear();")?.migrationBlockers).toEqual([]);
    expect(blockers(".where(eq(userPaymentStatus.year, year));")?.migrationBlockers).toEqual(["year-predicate"]);
    expect(blockers("export function resolve(orgId: string, year: number) {}")?.migrationBlockers).toEqual([]);
    expect(blockers('export * from "./active-year";\nconst year = 1;')?.migrationBlockers).toEqual(["legacy-module"]);
  });

  it("records a year predicate in SQL text, unless the line guards it with event_id IS NULL", () => {
    const blockers = (content: string) =>
      scanSource("src/x.ts", `const year = 1;\n${content}`, SYMBOLS)?.migrationBlockers;
    expect(blockers("sql`FROM public.dues_payments dp WHERE dp.year = ${year}::int`;")).toEqual(["sql-year-predicate"]);
    expect(blockers("const q = 'SELECT 1 FROM shifts WHERE \"year\" = $1';")).toEqual(["sql-year-predicate"]);
    expect(blockers("const q = 'WHERE org_id = $9 AND \"year\" = $10';")).toEqual(["sql-year-predicate"]);
    expect(blockers("sql`AND s.year IN (${years})`;")).toEqual(["sql-year-predicate"]);
    expect(blockers("sql`WHERE camp_year = ANY(${years})`;")).toEqual(["sql-year-predicate"]);
    expect(blockers("sql`dp.year = ${year}::int AND dp.event_id IS NULL`;")).toEqual([]);
    expect(blockers("fetch(`/api/export?year=${year}`);")).toEqual([]);
    expect(blockers("fetch(`/api/export?org=1&year=${year}`);")).toEqual([]);
    expect(blockers("const label = `${year}`;")).toEqual([]);
  });

  it("records a SQL year comparison with an interpolated drizzle column on either side", () => {
    const blockers = (content: string) =>
      scanSource("src/x.ts", `const year = 1;\n${content}`, SYMBOLS)?.migrationBlockers;
    expect(blockers("sql`${view.year} = ${scope.year}`;")).toEqual(["sql-year-predicate"]);
    expect(blockers("sql`${t.year} IN ${years}`;")).toEqual(["sql-year-predicate"]);
    expect(blockers("sql`${t.campYear} >= ${from}`;")).toEqual(["sql-year-predicate"]);
    expect(blockers("sql`${t.startsOn} < ${scope.year}`;")).toEqual(["sql-year-predicate"]);
    expect(blockers("sql`dp.year BETWEEN ${from} AND ${to}`;")).toEqual(["sql-year-predicate"]);
    expect(blockers("sql`${t.eventId} = ${id}`;")).toEqual([]);
    // Prose is not SQL: a value-side `in` does not count.
    expect(blockers("throw new Error(`The date must fall in ${scope.year}`);")).toEqual([]);
  });

  it("records any drizzle comparison on a year column", () => {
    const blockers = (content: string) =>
      scanSource("src/x.ts", `const year = 1;\n${content}`, SYMBOLS)?.migrationBlockers;
    for (const call of [
      "inArray(t.year, years)",
      "notInArray(t.year, years)",
      "gte(t.year, 2024)",
      "lt(t.campYear, y)",
      "between(t.year, a, b)",
      "notBetween(t.year, a, b)",
    ]) {
      expect(blockers(`where(${call});`)).toEqual(["year-predicate"]);
    }
    expect(blockers("where(inArray(t.eventId, ids));")).toEqual([]);
    // Drizzle's names only: a lowercase "notinArray" is not a Drizzle operator.
    expect(blockers("where(notinArray(t.year, years));")).toEqual([]);
  });
});

describe("classify", () => {
  it("removed: a baseline row whose file no longer matches", () => {
    expect(classify("apps/portal/src/gone.tsx", null).disposition).toBe("removed");
  });

  it("historical: migrations and backfill scripts", () => {
    expect(classify("apps/x/supabase/migrations/1.sql", scan("apps/x/supabase/migrations/1.sql")).disposition).toBe(
      "historical",
    );
    expect(classify("scripts/backfill-event-finances.ts", scan("scripts/backfill-event-finances.ts")).disposition).toBe(
      "historical",
    );
  });

  it("legacy-backend: apps/wafflecamp behind the ADR-103 guard, even with legacy signals", () => {
    const path = "apps/wafflecamp/src/lib/x.ts";
    const result = classify(path, scan(path, { signals: { "legacy-operating-context": [1] }, eventAware: true }));
    expect(result).toMatchObject({ disposition: "legacy-backend", owner: "ADR-103" });
  });

  it("migrated: event-aware with no legacy-context signal left; year words may remain", () => {
    const path = "apps/portal/src/app/zz-synthetic/page.tsx";
    expect(
      classify(path, scan(path, { eventAware: true, signals: { "year-contract": [1], "event-context": [2] } }))
        .disposition,
    ).toBe("migrated");
    expect(
      classify(path, scan(path, { eventAware: true, signals: { "legacy-operating-context": [1] } })).disposition,
    ).toBe("owned:playa-0i3qp.11.2");
  });

  it.each([
    ["apps/portal/src/app/zz-synthetic/page.tsx", "clock-year", "owned:playa-0i3qp.11.2"],
    ["packages/db/src/queries/payments.ts", "year-predicate", "owned:playa-0i3qp.11.103"],
    // Closed owner (playa-0i3qp.11.5): a blocker with no reviewed exception fails as unclassified.
    ["packages/portal-data/src/zz-synthetic/index.ts", "legacy-module", "unclassified"],
  ] as const)("not migrated: event-aware %s with a %s blocker keeps its owner", (path, blocker, disposition) => {
    const blocked = scan(path, { eventAware: true, signals: { "year-contract": [1] }, migrationBlockers: [blocker] });
    expect(classify(path, blocked).disposition).toBe(disposition);
  });

  it.each([
    ["apps/portal/src/app/admin/bookkeeping/components/close-year-button.tsx", "close-year"],
    ["packages/db/src/__tests__/pla1295-org-scope-rollover-year.integration.test.ts", "rollover"],
    ["services/api/src/routes/v1/inventory.ts", "inventory"],
    ["packages/portal-data/src/members/photo-export.ts", "photo exports"],
    ["packages/mcp/src/tools/burning-man.ts", "Burning Man"],
    ["packages/db/src/queries/bm.ts", "Burning Man"],
    ["apps/portal/src/app/api/playaos/packing/route.ts", "personal packing"],
    ["packages/ui/src/directory-profile-card.tsx", "yearsAttended"],
  ])("annual-exception: %s", (path, reasonPart) => {
    const result = classify(path, scan(path, { signals: { "year-contract": [1] } }));
    expect(result.disposition).toBe("annual-exception");
    expect(result.owner).toBe("ADR-132");
    expect(result.reason).toContain(reasonPart);
  });

  it("annual-exception does not swallow the member directory pages owned by the portal cutover", () => {
    const path = "apps/portal/src/app/member/directory/page.tsx";
    expect(classify(path, scan(path, { signals: { "year-contract": [1] } })).disposition).not.toBe("annual-exception");
  });

  it("external-id: provider/calendar/webhook ids with no year or legacy signal", () => {
    const path = "packages/portal-data/src/google/calendar.ts";
    const external = scan(path, { externalEventIdOnly: true, signals: { "event-context": [3] } });
    expect(classify(path, external)).toMatchObject({ disposition: "external-id", owner: "ADR-128" });
    const yearish = scan(path, { externalEventIdOnly: true, signals: { "event-context": [3], "year-contract": [4] } });
    expect(classify(path, yearish).disposition).not.toBe("external-id");
  });

  it("owned: every prefix ends at a delimiter, so a sibling-named file is not captured", () => {
    for (const rule of OWNER_RULES) expect(rule.prefix, rule.prefix).toMatch(/[./]$/);
    expect(ownerFor("packages/db/src/queries/dashboard.test.ts")?.owner).toBe("playa-0i3qp.11.103");
    expect(ownerFor("packages/db/src/queries/dashboard-old.ts")?.owner).not.toBe("playa-0i3qp.11.103");
  });

  it("owned: the longest path prefix wins", () => {
    expect(ownerFor("apps/portal/src/app/admin/settings/dates/page.tsx")?.owner).toBe("playa-0i3qp.11.2.18");
    expect(ownerFor("apps/portal/src/app/admin/settings/fees/page.tsx")?.owner).toBe("playa-0i3qp.11.2.17");
    expect(ownerFor("apps/portal/src/app/admin/dashboard/page.tsx")?.owner).toBe("playa-0i3qp.11.2.16");
    expect(ownerFor("services/api/src/routes/v1/member-payments.ts")?.owner).toBe("playa-0i3qp.11.3.4");
    expect(ownerFor("services/api/src/routes/v1/members.ts")?.owner).toBe("playa-0i3qp.11.3.6");
    expect(ownerFor("packages/portal-data/src/queries/camp-years.ts")?.owner).toBe("playa-0i3qp.11.5.9");
    expect(ownerFor("supabase/functions/process-queue/index.ts")?.owner).toBe("playa-0i3qp.11.4");
    const path = "packages/db/src/queries/payments.ts";
    expect(classify(path, scan(path))).toMatchObject({
      disposition: "owned:playa-0i3qp.11.103",
      owner: "playa-0i3qp.11.103",
    });
  });

  it("unclassified: no rule and no owner prefix", () => {
    const path = "apps/new-camp-site/lib/roster.ts";
    const legacy = scan(path, { signals: { "legacy-operating-context": [1] } });
    expect(classify(path, legacy)).toEqual({ disposition: "unclassified", owner: "-", reason: "" });
    expect(classify(path, scan(path)).disposition).toBe("not-annual");
  });
});

describe("buildInventory and TSV", () => {
  it("writes a removed path once even when the baseline lists it twice", () => {
    const gone = row("apps/portal/src/gone.tsx");
    expect(buildInventory([], [gone, gone]).map((r) => r.path)).toEqual(["apps/portal/src/gone.tsx"]);
  });

  it("keeps baseline rows that no longer match as removed and sorts by path", () => {
    const baseline = [row("apps/portal/src/z.tsx"), row("apps/portal/src/gone.tsx")];
    const rows = buildInventory([scan("apps/portal/src/z.tsx"), scan("apps/portal/src/a.tsx")], baseline);
    expect(rows.map((r) => [r.path, r.disposition])).toEqual([
      ["apps/portal/src/a.tsx", "owned:playa-0i3qp.11.2"],
      ["apps/portal/src/gone.tsx", "removed"],
      ["apps/portal/src/z.tsx", "owned:playa-0i3qp.11.2"],
    ]);
  });

  it("round-trips through the TSV format and reads the legacy five-column manifest", () => {
    const rows = [row("apps/portal/src/a.tsx")];
    expect(parseInventory(serializeInventory(rows))).toEqual(rows);
    const legacy = parseInventory(
      "path\tsurface\tkind\tsignals\tmatch_lines\napps/portal/src/a.tsx\tapps/portal\tsource-candidate\tyear-contract\tyear-contract:1\n",
    );
    expect(legacy[0]).toMatchObject({ path: "apps/portal/src/a.tsx", disposition: "", reason: "" });
  });

  it("reads the old 8-column file with signals and match_lines, ignoring those columns", () => {
    const [old] = parseInventory(
      "path\tsurface\tkind\tsignals\tmatch_lines\tdisposition\towner\treason\n" +
        "apps/portal/src/a.tsx\tapps/portal\tsource-candidate\tyear-contract\tyear-contract:1\tmigrated\t-\tok\n",
    );
    expect(old).toEqual({
      path: "apps/portal/src/a.tsx",
      surface: "apps/portal",
      kind: "source-candidate",
      disposition: "migrated",
      owner: "-",
      reason: "ok",
    });
  });

  it("rejects a manifest whose header is missing a discovery column", () => {
    expect(() => parseInventory("path\tsurface\napps/portal/src/a.tsx\tapps/portal\n")).toThrow(
      /missing column\(s\) kind/,
    );
  });

  it("commits only stable columns, so line-number churn never reaches git (playa-0i3qp.11.24)", () => {
    expect(HEADER).toEqual(["path", "surface", "kind", "disposition", "owner", "reason"]);
    const [header, line] = serializeInventory([row("apps/portal/src/a.tsx")]).split("\n");
    expect(header?.split("\t")).toEqual([...HEADER]);
    expect(line?.split("\t")).toHaveLength(HEADER.length);
  });
});

describe("merging the TSV (playa-0i3qp.11.24)", () => {
  /** 3-way merge with git's own file merge; returns null on a conflict. */
  function merge(base: string, ours: string, theirs: string, union = false): string | null {
    const dir = mkdtempSync(join(tmpdir(), "inventory-merge-"));
    try {
      const [b, o, t] = ["base", "ours", "theirs"].map((name) => join(dir, name));
      writeFileSync(b as string, base);
      writeFileSync(o as string, ours);
      writeFileSync(t as string, theirs);
      try {
        const driver = union ? ["--union"] : [];
        execFileSync("git", ["merge-file", ...driver, o as string, b as string, t as string], { stdio: "ignore" });
      } catch {
        return null;
      }
      return readFileSync(o as string, "utf8");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const area = (prefix: string) => Array.from({ length: 5 }, (_, i) => `${prefix}/file-${i}.ts`);
  const baseScans = [...area("apps/portal/src/a"), ...area("packages/portal-data/src/b")].map((path) => scan(path));
  const build = (scans: FileScan[]) => serializeInventory(buildInventory(scans, []));
  const base = build(baseScans);
  // Branch A adds a file in one area and shifts line numbers in files it edits.
  const aScans = [
    ...baseScans.map((s) => (s.path.includes("/a/") ? { ...s, signals: { "affected-domain": [40, 41] } } : s)),
    scan("apps/portal/src/a/new.ts"),
  ];
  // Branch B adds a file in a different area.
  const bScans = [...baseScans, scan("packages/portal-data/src/b/new.ts")];

  it("merges two PRs that add rows in different areas, in either order", () => {
    const expected = build([...aScans, scan("packages/portal-data/src/b/new.ts")]);
    expect(merge(base, build(aScans), build(bScans))).toBe(expected);
    expect(merge(base, build(bScans), build(aScans))).toBe(expected);
  });

  it("leaves a row unchanged when only its line numbers moved", () => {
    const moved = baseScans.map((s) => ({ ...s, signals: { "affected-domain": [99] } }));
    expect(build(moved)).toBe(base);
  });

  describe("with the union driver (.gitattributes)", () => {
    const path = "apps/portal/src/a/file-2.ts";
    const reclassify = (disposition: string) =>
      serializeInventory(
        buildInventory(baseScans, []).map((r) => (r.path === path ? { ...r, disposition, reason: disposition } : r)),
      );

    it("sets the union driver on the committed TSV", () => {
      const attr = execFileSync("git", ["check-attr", "merge", "--", INVENTORY_PATH], { encoding: "utf8" });
      expect(attr.trim()).toBe(`${INVENTORY_PATH}: merge: union`);
    });

    it("keeps both rows when both sides change one row, and --check fails until regenerated", () => {
      const merged = merge(base, reclassify("migrated"), reclassify("not-annual"), true);
      expect(merged).not.toBeNull();
      const rows = parseInventory(merged ?? "");
      expect(rows.filter((r) => r.path === path)).toHaveLength(2);
      expect(checkInventory(rows, baseScans).errors).toContain(`${path}: listed more than once; regenerate`);
      const regenerated = buildInventory(baseScans, rows);
      expect(checkInventory(regenerated, baseScans).errors).toEqual([]);
    });

    it("fails --check when both sides add rows at the same spot in the wrong order", () => {
      const ours = build([...baseScans, scan("apps/portal/src/a/file-2b.ts")]);
      const theirs = build([...baseScans, scan("apps/portal/src/a/file-2a.ts")]);
      const rows = parseInventory(merge(base, ours, theirs, true) ?? "");
      const scans = [...baseScans, scan("apps/portal/src/a/file-2a.ts"), scan("apps/portal/src/a/file-2b.ts")];
      expect(checkInventory(rows, scans).errors).toEqual([
        "apps/portal/src/a/file-2a.ts: row is out of path order; regenerate",
      ]);
      expect(checkInventory(buildInventory(scans, rows), scans).errors).toEqual([]);
    });
  });
});

describe("checkInventory", () => {
  const legacyScan = scan("apps/portal/src/app/zz-new/page.tsx", { signals: { "legacy-operating-context": [4] } });

  it("passes when every discovered file has a classified row", () => {
    expect(checkInventory([rowFromScan(legacyScan)], [legacyScan])).toEqual({ errors: [], warnings: [] });
  });

  it("fails when a new file with a camp_years/active-year signal has no row", () => {
    const { errors } = checkInventory([], [legacyScan]);
    expect(errors).toEqual([expect.stringContaining("apps/portal/src/app/zz-new/page.tsx: candidate")]);
  });

  it("fails when a new source candidate with only weaker signals has no row", () => {
    const weak = scan("apps/portal/src/app/admin/new/page.tsx");
    expect(checkInventory([], [weak]).errors).toEqual([
      "apps/portal/src/app/admin/new/page.tsx: candidate (affected-domain) has no inventory row",
    ]);
  });

  it("only warns for a missing test row with weaker signals", () => {
    const weak = scan("apps/portal/src/app/admin/new/page.test.tsx");
    expect(checkInventory([], [weak])).toEqual({ errors: [], warnings: [expect.stringContaining("no inventory row")] });
  });

  it("fails when a classified file regresses: its row no longer matches its current classification", () => {
    const path = "apps/portal/src/app/zz-synthetic/page.tsx";
    const migrated = scan(path, { eventAware: true, signals: { "year-contract": [1] } });
    const regressed = scan(path, { eventAware: true, signals: { "legacy-operating-context": [2] } });
    expect(checkInventory([rowFromScan(migrated)], [migrated]).errors).toEqual([]);
    expect(checkInventory([rowFromScan(migrated)], [regressed]).errors).toEqual([
      `${path}: row says "migrated" but the file now classifies as "owned:playa-0i3qp.11.2"`,
    ]);
  });

  it("fails when a discovered source candidate classifies as unclassified", () => {
    const orphan = scan("apps/new-camp-site/lib/roster.ts", { signals: { "legacy-operating-context": [1] } });
    const { errors } = checkInventory([rowFromScan(orphan)], [orphan]);
    expect(errors).toContain("apps/new-camp-site/lib/roster.ts: source candidate matches no disposition rule");
    expect(errors).toContain("apps/new-camp-site/lib/roster.ts: source-candidate row lacks disposition or reason");
  });

  it("reports an unclassified test once, not again as an unclassified row", () => {
    const path = "packages/portal-data/src/unowned/orphan.test.ts";
    const orphan = scan(path, { kind: "tests", signals: { "legacy-operating-context": [1] } });
    const errors = checkInventory([row(path, { kind: "tests", disposition: "unclassified" })], [orphan]).errors;
    expect(errors).toEqual([`${path}: test matches no disposition rule`]);
  });

  it("fails on an unclassified, empty or unknown source-candidate row", () => {
    const path = "apps/portal/src/x.tsx";
    const discovered = [scan(path)];
    expect(checkInventory([row(path, { disposition: "unclassified", reason: "x" })], discovered).errors).toEqual([
      `${path}: row is unclassified`,
    ]);
    expect(checkInventory([row(path, { reason: "" })], discovered).errors).toEqual([
      `${path}: source-candidate row lacks disposition or reason`,
    ]);
    expect(checkInventory([row(path, { disposition: "maybe" })], discovered).errors).toEqual([
      `${path}: unknown disposition "maybe"`,
    ]);
  });

  it("does not require a disposition on test rows", () => {
    const path = "apps/portal/src/x.test.tsx";
    expect(checkInventory([row(path, { disposition: "", reason: "" })], [scan(path)]).errors).toEqual([]);
  });

  it("warns on a stale row that should now be removed", () => {
    expect(checkInventory([row("apps/portal/src/gone.tsx")], []).warnings).toEqual([
      "apps/portal/src/gone.tsx: no longer matches discovery; regenerate to mark it removed",
    ]);
  });
});
