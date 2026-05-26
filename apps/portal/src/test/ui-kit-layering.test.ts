import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const repoRoot = join(__dirname, "../../../..");
const portalRoot = join(repoRoot, "apps/portal");
const thisFile = join(portalRoot, "src/test/ui-kit-layering.test.ts");

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return listSourceFiles(path);
    return /\.(tsx?|jsx?)$/.test(entry) ? [path] : [];
  });
}

describe("portal UI kit layering", () => {
  it("depends on the branded kit and SDK without source imports from headless @playaos/ui", () => {
    const packageJson = JSON.parse(readFileSync(join(portalRoot, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    const nextConfig = readFileSync(join(portalRoot, "next.config.ts"), "utf8");
    const sourceImports = listSourceFiles(join(portalRoot, "src")).flatMap((path) => {
      if (path === thisFile) return [];
      const content = readFileSync(path, "utf8");
      const hasUiImport = /from ['"]@playaos\/ui['"]/.test(content);
      return hasUiImport ? [path.replace(`${portalRoot}/`, "")] : [];
    });

    expect(packageJson.dependencies).toMatchObject({
      "@playaos/sdk": "workspace:*",
      "@playaos/ui-kit": "workspace:*",
    });
    expect(nextConfig).toContain('"@playaos/ui-default"');
    expect(nextConfig).toContain('"@playaos/ui-kit"');
    expect(nextConfig).toContain('"@playaos/sdk"');
    expect(sourceImports).toEqual([]);
  });
});
