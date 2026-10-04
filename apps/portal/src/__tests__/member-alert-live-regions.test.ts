import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * PLA-1302 — WCAG 4.1.3 (Status Messages). A member-path error that fails an
 * action must reach a live region so a screen reader announces it instead of
 * silence.
 *
 * Two error idioms exist on the member surface and both are covered:
 *   - the daisyUI `alert alert-error` banner
 *   - a plain `text-error` paragraph/div
 *
 * The admin surface has the same gap and is tracked separately (PLA-1306); this
 * guard is deliberately scoped to the member paths named in PLA-1302 so it does
 * not fail CI on that pre-existing gap.
 */
const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(__dirname, "..");

const MEMBER_DIRS = [join(SRC, "app/member"), join(SRC, "components/member")];
const EXTRA_FILES = [
  join(SRC, "components/documents/sign-document-dialog.tsx"),
  join(SRC, "components/documents/document-viewer-dialog.tsx"),
];

function listTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listTsx(full));
      continue;
    }
    if (entry.name.endsWith(".tsx") && !entry.name.includes(".test.")) out.push(full);
  }
  return out;
}

// Opening JSX tags that present an error, best-effort over the literal forms in
// this codebase. `[^>]*` stops at the first `>` — a `>` inside a JSX expression
// in the tag would truncate the match, so a banner written that way is not
// scanned (no such site exists today; the guard is a tripwire, not a parser).
// The role must be a real `role` attribute (not `data-role`) whose value is or
// contains "alert" — literal `role="alert"`/`role='alert'` or a conditional
// `role={isError ? "alert" : "status"}`.
const ERROR_TAG_PATTERNS = [/<[a-zA-Z][^>]*alert alert-error[^>]*>/g, /<(?:p|div|span)[^>]*text-error[^>]*>/g];

const ROLE_ALERT_RE = /(?:^|\s)role=(?:"alert"|'alert'|\{[^}]*["']alert["'])/;

describe("member-path error banners carry role=alert (PLA-1302)", () => {
  const files = [...MEMBER_DIRS.flatMap(listTsx), ...EXTRA_FILES];

  it("found the member surface to scan (guard is not vacuous)", () => {
    expect(files.length).toBeGreaterThan(10);
    for (const file of EXTRA_FILES) expect(files).toContain(file);
  });

  it("every member error banner declares role=alert", () => {
    let seen = 0;
    const offenders: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const pattern of ERROR_TAG_PATTERNS) {
        for (const match of source.matchAll(pattern)) {
          seen += 1;
          if (!ROLE_ALERT_RE.test(match[0])) {
            offenders.push(`${file.replace(`${SRC}/`, "")}: ${match[0].slice(0, 100)}`);
          }
        }
      }
    }

    // A refactor that deletes every error banner should update this guard rather
    // than silently pass it. ~20 error tags existed when PLA-1302 landed.
    expect(seen).toBeGreaterThanOrEqual(15);
    expect(offenders).toEqual([]);
  });
});
