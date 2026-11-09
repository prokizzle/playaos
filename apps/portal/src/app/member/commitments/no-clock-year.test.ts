import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The commitments page and its save resolve the year from the request scope (ADR-132,
 * playa-0i3qp.11.48). Neither reads the clock's year or the deprecated active-year helpers.
 * (`new Date()` for `updatedAt` timestamps is fine; only a calendar year is banned.)
 */

const FILES = ["actions.ts", "page.tsx"];
const CLOCK_YEAR = /getFullYear\(|getUTCFullYear\(/;
const LEGACY_YEAR = /\bgetActiveCampYear\b|\bgetActiveYear\b/;

describe("commitments reads no clock year", () => {
  it.each(FILES)("%s", (file) => {
    const source = readFileSync(join(__dirname, file), "utf8");
    expect(source).not.toMatch(CLOCK_YEAR);
    expect(source).not.toMatch(LEGACY_YEAR);
  });
});
