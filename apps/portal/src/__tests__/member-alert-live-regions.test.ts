import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * PLA-1302 — WCAG 4.1.3 (Status Messages). Member-path error banners must carry
 * role="alert" so a screen reader announces a failed action instead of silence.
 * The admin surface has the same gap and is tracked separately; this guard is
 * deliberately scoped to the member paths named in PLA-1302 so it stays honest.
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

// An opening JSX tag carrying the daisyUI error class. Single-tag match — the
// `[^>]*` bounds stop at the tag's closing `>`.
const ERROR_TAG_RE = /<[a-zA-Z][^>]*className="alert alert-error[^"]*"[^>]*>/g;

describe("member-path error banners carry a role attribute (PLA-1302)", () => {
  const files = [...MEMBER_DIRS.flatMap(listTsx), ...EXTRA_FILES];

  it("found the member surface to scan (guard is not vacuous)", () => {
    expect(files.length).toBeGreaterThan(10);
    for (const file of EXTRA_FILES) expect(files).toContain(file);
  });

  it("every `alert alert-error` tag declares a role and there are none left orphaned", () => {
    let seen = 0;
    const offenders: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(ERROR_TAG_RE)) {
        seen += 1;
        if (!match[0].includes("role=")) {
          offenders.push(`${file.replace(`${SRC}/`, "")}: ${match[0].slice(0, 100)}`);
        }
      }
    }

    // A refactor that deletes every error banner should update this guard, not
    // silently pass it. 13 orphaned banners existed when PLA-1302 was filed.
    expect(seen).toBeGreaterThanOrEqual(10);
    expect(offenders).toEqual([]);
  });
});
