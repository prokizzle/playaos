// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  CLOSED_OWNERS,
  checkInventory,
  classify,
  classifyContext,
  classifyWith,
  type FileScan,
  type InventoryRow,
  kindOf,
  OPEN_OWNERS,
  OWNER_RULES,
  rowFromScan,
  scanSource,
  subjectOf,
  surfaceOf,
} from "./canonical-event-consumer-inventory";
import { ACTIVE_YEAR_READER_PATHS, ACTIVE_YEAR_READERS } from "./lib/active-year-readers";
import {
  EXCEPTION_RULES,
  REVIEWED_EXCEPTION_ENTRIES,
  REVIEWED_EXCEPTIONS,
} from "./lib/canonical-event-inventory-reviewed";

/** Inventory close (playa-0i3qp.11.5.11): owners, reviewed exceptions and the active-year ratchet agree. */

function scan(path: string, overrides: Partial<FileScan> = {}): FileScan {
  return {
    path,
    surface: surfaceOf(path),
    kind: kindOf(path),
    signals: { "legacy-operating-context": [1], "affected-domain": [1] },
    eventAware: false,
    externalEventIdOnly: false,
    legacyInCode: true,
    ...overrides,
  };
}

describe("owner sets", () => {
  it("puts every OWNER_RULES owner in exactly one of OPEN_OWNERS and CLOSED_OWNERS", () => {
    const owners = [...new Set(OWNER_RULES.map((rule) => rule.owner))];
    const misplaced = owners.filter((owner) => OPEN_OWNERS.has(owner) === CLOSED_OWNERS.has(owner));
    expect(misplaced).toEqual([]);
  });

  it("gives every OPEN_OWNERS entry an OWNER_RULES group", () => {
    // A merge that keeps an open owner whose group another PR removed would otherwise pass unseen.
    const ruleOwners = new Set(OWNER_RULES.map((rule) => rule.owner));
    expect([...OPEN_OWNERS].filter((owner) => !ruleOwners.has(owner))).toEqual([]);
  });

  it("gives every OWNER_RULES prefix exactly one owner", () => {
    // Two rules with the same prefix tie on specificity, so array order alone would pick the owner.
    const prefixes = OWNER_RULES.map((rule) => rule.prefix);
    expect(prefixes.filter((prefix, index) => prefixes.indexOf(prefix) !== index)).toEqual([]);
  });

  it("keeps OWNER_RULES groups and the owner sets sorted by bead id, so adjacent edits merge cleanly", () => {
    const sorted = (ids: readonly string[]) => [...ids].sort();
    const ruleOwners = OWNER_RULES.map((rule) => rule.owner);
    expect(ruleOwners).toEqual(sorted(ruleOwners));
    expect([...OPEN_OWNERS]).toEqual(sorted([...OPEN_OWNERS]));
    expect([...CLOSED_OWNERS]).toEqual(sorted([...CLOSED_OWNERS]));
  });

  it("fails a row owned by a closed bead", () => {
    const path = "apps/portal/src/app/admin/closed.ts";
    const row: InventoryRow = {
      path,
      surface: surfaceOf(path),
      kind: "source-candidate",
      disposition: "owned:playa-0i3qp.11.5",
      owner: "playa-0i3qp.11.5",
      reason: "x",
    };
    expect(checkInventory([row], []).errors).toContain(`${path}: owned by closed bead playa-0i3qp.11.5`);
  });
});

describe("active-year readers", () => {
  it("keeps the ratchet's path list identical to the reasoned list", () => {
    expect(ACTIVE_YEAR_READER_PATHS).toEqual(ACTIVE_YEAR_READERS.map((reader) => reader.path));
    expect(ACTIVE_YEAR_READERS.every((reader) => reader.reason.length > 0)).toBe(true);
  });

  it("lists each path once, so the path -> reason map never overwrites an entry", () => {
    expect(new Set(ACTIVE_YEAR_READER_PATHS).size).toBe(ACTIVE_YEAR_READER_PATHS.length);
  });

  it.each(ACTIVE_YEAR_READERS.map((reader) => [reader.path, reader.reason]))(
    "classifies %s as a reviewed exception or an open owner's row",
    (path, reason) => {
      const { disposition, owner, reason: why } = classify(path, scan(path));
      if (disposition === "reviewed-exception") expect(why).toBe(`active-year reader (ratchet): ${reason}`);
      else expect(OPEN_OWNERS.has(owner)).toBe(true);
    },
  );
});

describe("reviewed exceptions", () => {
  it("lists each path once, under a known rule, with a reason", () => {
    const paths = REVIEWED_EXCEPTION_ENTRIES.map((entry) => entry.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const entry of REVIEWED_EXCEPTION_ENTRIES) {
      expect(Object.keys(EXCEPTION_RULES)).toContain(entry.rule);
      expect(entry.reason.trim().length).toBeGreaterThan(20);
    }
  });

  it("reads the rule and reason for a listed path", () => {
    const path = "apps/portal/src/app/admin/important-dates/page.tsx";
    const result = classify(path, scan(path));
    expect(result.disposition).toBe("reviewed-exception");
    expect(result.reason).toContain(EXCEPTION_RULES["annual-scope-branch"]);
  });
});

describe("classifying an unowned file", () => {
  const path = "packages/portal-data/src/unowned/example.ts";

  it("is not-annual with no legacy word in code and no blocker", () => {
    expect(classify(path, scan(path, { legacyInCode: false, migrationBlockers: [] })).disposition).toBe("not-annual");
  });

  it("stays unclassified with a legacy word in code", () => {
    expect(classify(path, scan(path)).disposition).toBe("unclassified");
  });

  it("stays unclassified when its only annual read is a SQL year predicate", () => {
    const content = "export const lines = (year: number) => sql`FROM dues_payments dp WHERE dp.year = ${year}::int`;";
    const scanned = scanSource(path, content, new Set());
    expect(scanned?.legacyInCode).toBe(false);
    expect(classify(path, scanned).disposition).toBe("unclassified");
  });
});

describe("stale reviewed exceptions", () => {
  // A real entry: the check judges the file on its own signals, not on its membership in the map.
  const path = "packages/db/src/queries/vendors.ts";

  it("keeps an entry whose file would otherwise be unclassified", () => {
    expect(REVIEWED_EXCEPTIONS.has(path)).toBe(true);
    const stale = checkInventory([], [scan(path)]).errors.filter((error) => error.includes("REVIEWED_EXCEPTIONS"));
    expect(stale).toEqual([]);
  });

  it("fails an entry whose file dropped its last annual read", () => {
    const errors = checkInventory([], [scan(path, { legacyInCode: false, migrationBlockers: [] })]).errors;
    expect(errors).toContain(
      `${path}: REVIEWED_EXCEPTIONS entry is not needed (the file classifies without it); drop it`,
    );
  });

  it("fails an entry whose file is missing or untracked, with its own message", () => {
    const errors = checkInventory([], [], new Set()).errors;
    expect(errors).toContain(`${path}: REVIEWED_EXCEPTIONS entry points to a missing or untracked file; drop it`);
    expect(errors).not.toContain(
      `${path}: REVIEWED_EXCEPTIONS entry is not needed (the file classifies without it); drop it`,
    );
  });

  // Needs an apps/ entry in the real map; skipped once none is left.
  const appEntry = [...REVIEWED_EXCEPTIONS.keys()].find((key) => key.startsWith("apps/"));
  it.skipIf(appEntry === undefined)(
    "warns, rather than fails, for an entry under an app this checkout does not have",
    () => {
      const entry = appEntry ?? "";
      const appDir = entry.split("/").slice(0, 2).join("/");
      const result = checkInventory([], [], new Set([path]));
      expect(result.errors.filter((error) => error.startsWith(`${entry}:`))).toEqual([]);
      expect(result.warnings).toContain(
        `${entry}: REVIEWED_EXCEPTIONS entry is for ${appDir}/, which this checkout does not have`,
      );
      // With the app present but the file gone, the entry is stale as before.
      const present = checkInventory([], [], new Set([path, `${appDir}/package.json`]));
      expect(present.errors).toContain(
        `${entry}: REVIEWED_EXCEPTIONS entry points to a missing or untracked file; drop it`,
      );
    },
  );

  it("calls a tracked entry with no discovery signal not needed", () => {
    expect(checkInventory([], [], new Set([path])).errors).toContain(
      `${path}: REVIEWED_EXCEPTIONS entry is not needed (the file classifies without it); drop it`,
    );
  });
});

describe("tests", () => {
  const source = "packages/portal-data/src/unowned/example.ts";
  const test = "packages/portal-data/src/unowned/example.test.ts";

  it("finds the subject of a test, a variant test and a __tests__ test", () => {
    const tracked = new Set([source]);
    expect(subjectOf(test, tracked)).toBe(source);
    expect(subjectOf("packages/portal-data/src/unowned/example.scope.test.ts", tracked)).toBe(source);
    expect(subjectOf("packages/portal-data/src/unowned/__tests__/example.test.ts", tracked)).toBe(source);
    expect(subjectOf(test, new Set())).toBeUndefined();
  });

  it("follows its subject's disposition", () => {
    const scans = [scan(source, { legacyInCode: false, migrationBlockers: [] }), scan(test)];
    const result = classifyWith(test, scans[1] ?? null, classifyContext(scans));
    expect(result).toMatchObject({ disposition: "not-annual", reason: `follows its subject ${source}` });
  });

  it("stays unclassified when its subject is unclassified", () => {
    const scans = [scan(source), scan(test)];
    expect(classifyWith(test, scans[1] ?? null, classifyContext(scans)).disposition).toBe("unclassified");
  });

  it("makes a subjectless withLegacyAnnualSeed fixture a reviewed exception", () => {
    const fixture = scan("packages/db/src/__tests__/seeded.integration.test.ts", { seedsAnnualMirror: true });
    expect(rowFromScan(fixture).disposition).toBe("reviewed-exception");
  });
});
