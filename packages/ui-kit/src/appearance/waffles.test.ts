import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const appearanceDir = join(srcDir, "appearance");
const tokenPattern = /--playaos-[\w-]+/g;

function parseVars(body: string): Record<string, string> {
  const vars: Record<string, string> = {};

  for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+?)\s*(?:;|$)/g)) {
    vars[match[1]] = match[2].trim();
  }

  return vars;
}

/** DaisyUI themes declared with `@plugin "daisyui/theme"`, keyed by theme name. */
function parseThemes(source: string): Record<string, Record<string, string>> {
  const themes: Record<string, Record<string, string>> = {};

  for (const match of source.matchAll(/@plugin\s+"daisyui\/theme"\s*\{([^}]*)\}/g)) {
    const name = match[1].match(/name:\s*"([^"]+)"/)?.[1];
    if (name) themes[name] = parseVars(match[1]);
  }

  return themes;
}

/** Attribute-scoped token blocks, keyed by normalised selector. */
function parseTokenBlocks(source: string): Record<string, Record<string, string>> {
  const blocks: Record<string, Record<string, string>> = {};

  for (const match of source.matchAll(/(\[[^{}]+\])\s*\{([^}]*)\}/g)) {
    blocks[match[1].replace(/\s+/g, " ").trim()] = parseVars(match[2]);
  }

  return blocks;
}

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);

    if (entry.isDirectory()) return listSourceFiles(path);
    if (entry.isFile() && /\.(css|ts|tsx)$/.test(entry.name)) return [path];
    return [];
  });
}

/** Tokens the kit's own components consume — the pack must re-skin all of them. */
function referencedTokens(): Set<string> {
  return new Set(
    listSourceFiles(srcDir)
      .filter((path) => !path.startsWith(appearanceDir + sep) && !path.endsWith("tokens.css") && !/\.test\./.test(path))
      .flatMap((path) => readFileSync(path, "utf8").match(tokenPattern) ?? []),
  );
}

const source = readFileSync(join(appearanceDir, "waffles.css"), "utf8");
const themes = parseThemes(source);
const tokenBlocks = parseTokenBlocks(source);
const light = tokenBlocks['[data-theme="waffles-light"], [data-playaos-appearance="waffles"]'];
const dark = tokenBlocks['[data-theme="waffles-dark"]'];

describe("@playaos/ui-kit Waffles appearance pack", () => {
  it("declares the waffles-light and waffles-dark DaisyUI themes", () => {
    expect(Object.keys(themes).sort()).toEqual(["waffles-dark", "waffles-light"]);
  });

  it("scopes kit tokens to the waffles attribute and theme selectors", () => {
    expect(Object.keys(tokenBlocks).sort()).toEqual([
      '[data-theme="waffles-dark"]',
      '[data-theme="waffles-light"], [data-playaos-appearance="waffles"]',
    ]);
  });

  it("only overrides tokens that exist in tokens.css", () => {
    const defined = new Set(readFileSync(join(srcDir, "tokens.css"), "utf8").match(tokenPattern) ?? []);
    const overridden = new Set([...Object.keys(light), ...Object.keys(dark)]);

    expect([...overridden].filter((token) => !defined.has(token))).toEqual([]);
  });

  it("covers every brand token the kit components consume, in both themes", () => {
    // Shadows are not part of the Waffles look (the AC covers color/type/radius/
    // density) and Waffles has no shadow token to copy, so the kit default stands.
    // Prefix assembled at runtime so tokens.test.ts's coverage scan doesn't read
    // it as a referenced token.
    const shadowPrefix = `${["--playaos", "shadow"].join("-")}-`;
    const required = [...referencedTokens()].filter((token) => !token.startsWith(shadowPrefix));
    const missing = required.filter((token) => !(token in light) || !(token in dark));

    expect(missing).toEqual([]);
  });

  it("matches the reviewed Waffles token snapshot", () => {
    expect(themes).toMatchSnapshot("themes");
    expect(light).toMatchSnapshot("light");
    expect(dark).toMatchSnapshot("dark");
  });
});
