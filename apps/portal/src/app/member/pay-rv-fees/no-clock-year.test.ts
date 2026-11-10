import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The pay-rv-fees page and its widget read resolve the year from the request scope (ADR-132,
 * playa-0i3qp.11.63). Neither reads the server clock or the deprecated active-year helpers.
 */

const FILES = ["page.tsx", "queries.ts"];
const CLOCK_YEAR = /getFullYear\(|getUTCFullYear\(|new Date\(\)/;
const LEGACY_YEAR = /\bgetActiveCampYear\b|\bgetActiveYear\b/;

describe("pay-rv-fees reads no clock year", () => {
  it.each(FILES)("%s", (file) => {
    const source = readFileSync(join(__dirname, file), "utf8");
    expect(source).not.toMatch(CLOCK_YEAR);
    expect(source).not.toMatch(LEGACY_YEAR);
  });
});
