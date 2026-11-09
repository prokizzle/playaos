import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The pay-dues page and its save resolve the year from the request scope (ADR-132,
 * playa-0i3qp.11.45). Neither reads the server clock or the deprecated active-year helpers.
 */

const FILES = ["actions.ts", "page.tsx"];
const CLOCK_YEAR = /getFullYear\(|getUTCFullYear\(|new Date\(\)/;
const LEGACY_YEAR = /\bgetActiveCampYear\b|\bgetActiveYear\b/;

describe("pay-dues reads no clock year", () => {
  it.each(FILES)("%s", (file) => {
    const source = readFileSync(join(__dirname, file), "utf8");
    expect(source).not.toMatch(CLOCK_YEAR);
    expect(source).not.toMatch(LEGACY_YEAR);
  });
});
