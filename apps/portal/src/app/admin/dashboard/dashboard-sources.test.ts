import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * ADR-132 marker: the dashboard page and its sections take the scope the page resolved. None of them
 * may fall back to the active year, the server clock's year, or a member_camp_years year filter.
 * The annual path's year-keyed views live in dashboard-queries.ts, behind the scope.
 */
const FILES = [
  "page.tsx",
  "sections/dashboard-header.tsx",
  "sections/dashboard-stats.tsx",
  "sections/needs-attention.tsx",
  "sections/onboarding-section.tsx",
];

const FORBIDDEN = ["getActiveYear", "getActiveCampYear", "getFullYear", "memberCampYears", "toISOString().split"];

describe("admin dashboard sources", () => {
  it.each(FILES)("%s reads no active year, clock year or camp-year table", (file) => {
    const source = readFileSync(join(import.meta.dirname, file), "utf8");
    for (const marker of FORBIDDEN) expect(source).not.toContain(marker);
  });
});
