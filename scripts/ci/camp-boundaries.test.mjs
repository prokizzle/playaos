import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "../..");
function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.(?:[cm]?[jt]sx?|css)$/.test(entry.name) ? [path] : [];
  });
}
for (const [app, directories] of [
  ["wafflecamp", ["src"]],
  ["brc-pickleball-club", ["app", "lib"]],
]) {
  test(`${app} stays behind the public contract boundary`, () => {
    const directory = resolve(root, "apps", app);
    const manifest = JSON.parse(readFileSync(resolve(directory, "package.json"), "utf8"));
    const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
    for (const [name, version] of Object.entries(dependencies)) {
      assert.ok(!name.startsWith("@playa-os/"), `${app} depends on internal package ${name}`);
      if (name.startsWith("@playaos/"))
        assert.equal(version, "workspace:*", `${name} must resolve from this workspace`);
    }
    for (const path of directories.flatMap((name) => sourceFiles(resolve(directory, name)))) {
      const source = readFileSync(path, "utf8");
      assert.doesNotMatch(source, /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["']@playa-os\//, path);
      if (path.endsWith(".css")) {
        for (const match of source.matchAll(/^\s*@source\s+["'][^"'\n]*node_modules\/(@[^/"'\s]+\/[^/"'\s]+)/gm)) {
          assert.ok(
            Object.hasOwn(dependencies, match[1]),
            `${app} Tailwind source requires direct dependency ${match[1]}`,
          );
        }
      }
    }
  });
}
