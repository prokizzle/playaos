import { describe, expect, it } from "vitest";

import { APPS_WITH_AT_ALIAS, atAliasBases, resolveAtPath } from "../../vitest/resolve-at-alias";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Root Vitest resolves `@/` by the importing app (playa-0i3qp.11.35). An app test must load the
 * app's own module, never the root `src/` copy of the same path, or it passes against dead code.
 */

const ROOT = path.resolve(__dirname, "../..");
const AT_IMPORT = /(?:from\s+|import\(\s*|vi\.(?:mock|doMock|importActual)\(\s*)["'](@\/[^"']+)["']/g;

function appFiles(app: string): string[] {
  return execFileSync("git", ["ls-files", `apps/${app}/src`], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.(?:tsx?|mts)$/.test(file));
}

describe("root Vitest @/ alias (playa-0i3qp.11.35)", () => {
  it("resolves an app importer in that app's src only", () => {
    const importer = path.join(ROOT, "apps/portal/src/app/member/profile/profile-form.test.tsx");
    expect(atAliasBases(ROOT, importer)).toEqual(["apps/portal/src"]);
    expect(atAliasBases(ROOT, `${importer}?v=1`)).toEqual(["apps/portal/src"]);
    // Root src keeps its own copy first.
    expect(atAliasBases(ROOT, path.join(ROOT, "src/app/page.tsx"))[0]).toBe("src");
  });

  it("loads the portal directory card, not the root copy of the same path", () => {
    const importer = path.join(ROOT, "apps/portal/src/app/member/profile/profile-form.test.tsx");
    expect(fs.existsSync(path.join(ROOT, "src/components/member/directory-profile-card.tsx"))).toBe(true);
    expect(resolveAtPath(ROOT, "@/components/member/directory-profile-card", importer)).toBe(
      path.join(ROOT, "apps/portal/src/components/member/directory-profile-card.tsx"),
    );
  });

  it.each(APPS_WITH_AT_ALIAS)("every @/ import in apps/%s resolves inside that app", (app) => {
    const outside: string[] = [];
    for (const file of appFiles(app)) {
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      for (const [, id] of text.matchAll(AT_IMPORT)) {
        const resolved = resolveAtPath(ROOT, id ?? "", path.join(ROOT, file));
        if (!resolved?.startsWith(path.join(ROOT, `apps/${app}/src`) + path.sep)) {
          outside.push(`${file}: ${id} -> ${resolved ? path.relative(ROOT, resolved) : "unresolved"}`);
        }
      }
    }
    expect(outside).toEqual([]);
  });
});
