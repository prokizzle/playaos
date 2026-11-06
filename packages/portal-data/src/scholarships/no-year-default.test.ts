import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Scholarship reads and writes take a scope the caller resolved (ADR-132), so nothing in this
 * folder may fall back to the active camp year or the server clock (playa-0i3qp.11.4.11).
 */
const FORBIDDEN = /\bgetActiveCampYear\b|\bgetActiveYear\b|getFullYear\(|queries\/active-year/;

describe("scholarship scope guard", () => {
  const dir = __dirname;
  const sources = readdirSync(dir).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));

  it("scans the scholarship modules", () => {
    expect(sources.length).toBeGreaterThan(0);
  });

  it.each(sources)("%s has no active-year or clock default", (name) => {
    expect(readFileSync(join(dir, name), "utf8")).not.toMatch(FORBIDDEN);
  });
});
