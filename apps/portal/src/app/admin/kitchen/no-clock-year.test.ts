import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Kitchen and shopping take their year from the rendered event scope (ADR-132,
 * playa-0i3qp.11.2.15): never the server clock, and never the clock-free but event-blind active
 * camp year lookup. A new read or write that reaches for either would leak rows across events.
 */

const ADMIN = join(__dirname, "..");
const SCOPED_FILES = [
  "kitchen/page.tsx",
  "kitchen/actions.ts",
  "kitchen/briefing/page.tsx",
  "kitchen/inventory/page.tsx",
  "kitchen/menu-planning/page.tsx",
  "shopping/page.tsx",
  "shopping/actions.ts",
];
const FORBIDDEN = /getFullYear|getActiveCampYear/;

describe("kitchen and shopping never derive the year from the clock", () => {
  it.each(SCOPED_FILES)("%s has no getFullYear or getActiveCampYear", (file) => {
    const source = readFileSync(join(ADMIN, file), "utf8");
    const hits = source
      .split("\n")
      .map((line, index) => ({ line: index + 1, text: line }))
      .filter(({ text }) => FORBIDDEN.test(text))
      .map(({ line, text }) => `${file}:${line} ${text.trim()}`);
    expect(hits).toEqual([]);
  });
});
