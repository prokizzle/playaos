import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The dusk sidebar carries brand identity in BOTH theme modes: a light dust
 * surface in light mode, the dusk night in dark mode. A future edit that adds a
 * token to one mode but not the other would strand the other mode on unreadable
 * inherited colours, so this asserts the two token blocks stay paired.
 */
const __dirname = dirname(fileURLToPath(import.meta.url));
const CSS = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8");

/** Text between the `{` and matching `}` of the first rule with this selector. */
function ruleBody(selector: string): string {
  const start = CSS.indexOf(selector);
  if (start === -1) return "";
  const open = CSS.indexOf("{", start);
  let depth = 0;
  let end = open;
  for (; end < CSS.length; end++) {
    if (CSS[end] === "{") depth++;
    else if (CSS[end] === "}" && --depth === 0) break;
  }
  return CSS.slice(open, end);
}

const THEMED_TOKENS = [
  "--sidebar-surface",
  "--sidebar-text",
  "--sidebar-muted",
  "--sidebar-hover",
  "--sidebar-focus",
  "--sidebar-hairline",
];

describe("sidebar brand identity is defined for both theme modes", () => {
  const light = ruleBody(".playa-app {");
  const dark = ruleBody(".dark .playa-app {");

  it("has a light-mode and a dark-mode token block", () => {
    expect(light.length).toBeGreaterThan(0);
    expect(dark.length).toBeGreaterThan(0);
  });

  it.each(THEMED_TOKENS)("defines %s in light and dark", (token) => {
    expect(light, `${token} missing from the light block`).toContain(token);
    expect(dark, `${token} missing from the dark block`).toContain(token);
  });

  it("paints the sidebar from the tokens rather than a fixed gradient", () => {
    const aside = ruleBody(".playa-app .drawer-side aside {");
    expect(aside).toContain("var(--sidebar-surface)");
    expect(aside).toContain("var(--sidebar-text)");
  });
});
