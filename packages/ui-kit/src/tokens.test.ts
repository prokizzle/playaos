import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = dirname(fileURLToPath(import.meta.url));
const tokenPattern = /--playaos-[\w-]+/g;

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);

    if (entry.isDirectory()) return listSourceFiles(path);
    if (entry.isFile() && /\.(css|ts|tsx)$/.test(entry.name)) return [path];
    return [];
  });
}

function extractTokens(source: string) {
  return source.match(tokenPattern) ?? [];
}

describe("PlayaOS CSS tokens", () => {
  it("defines every PlayaOS CSS variable referenced by ui-kit source files", () => {
    const definedTokens = new Set(extractTokens(readFileSync(join(srcDir, "tokens.css"), "utf8")));
    const referencedTokens = new Set(
      listSourceFiles(srcDir).flatMap((path) => extractTokens(readFileSync(path, "utf8"))),
    );

    const missingTokens = [...referencedTokens].filter((token) => !definedTokens.has(token));

    expect(missingTokens).toEqual([]);
  });
});
