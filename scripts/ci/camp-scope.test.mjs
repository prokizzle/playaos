import {
  CAMP_FILE_CONSUMERS,
  CAMP_PACKAGE_CONSUMERS,
  SCANNER_DOC_INPUTS,
  selectScope,
  selectsScannerTests,
} from "./camp-scope.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

const all = { core: true, wafflecamp: true, brc: true, mobile: true };
test("camp edits select only their own app", () => {
  assert.deepEqual(selectScope(["apps/wafflecamp/src/app/page.tsx"]), {
    core: false,
    wafflecamp: true,
    brc: false,
    mobile: false,
  });
  assert.deepEqual(selectScope(["apps/brc-pickleball-club/app/page.tsx"]), {
    core: false,
    wafflecamp: false,
    brc: true,
    mobile: false,
  });
});
test("mixed app edits select both camps", () => {
  assert.deepEqual(selectScope(["apps/wafflecamp/package.json", "apps/brc-pickleball-club/lib/auth.ts"]), {
    core: false,
    wafflecamp: true,
    brc: true,
    mobile: false,
  });
});
test("shared contracts, workspace config, CI and unknown paths select everything", () => {
  for (const path of [
    "services/api/src/index.ts",
    "apps/auth/src/app/oauth/token/route.ts",
    "pnpm-lock.yaml",
    "package.json",
    "tsconfig.json",
    "packages/tsconfig.base.json",
    "biome.json",
    ".github/workflows/ci.yml",
    "scripts/ci/camp-scope.mjs",
    "new-directory/file.ts",
    ".husky/pre-push",
  ]) {
    assert.deepEqual(selectScope([path]), all, path);
  }
});

test("non-camp app, internal package and backend edits run only core", () => {
  for (const path of [
    "apps/portal/src/app/member/layout.tsx",
    "packages/db/src/queries/events.ts",
    "packages/portal-data/src/members/event-readiness.ts",
    "packages/mcp/src/index.ts",
    "packages/sdk/src/index.ts",
    "packages/embed-sdk/src/index.ts",
    "services/ai/src/index.ts",
    "src/app/(marketing)/page.tsx",
    "supabase/migrations/20261101000000_example.sql",
    "scripts/export-openapi.ts",
    // Names that collide with Object.prototype members must not be read as consumer lists.
    "packages/toString/src/index.ts",
    "packages/constructor/src/index.ts",
  ]) {
    assert.deepEqual(selectScope([path]), { core: true, wafflecamp: false, brc: false, mobile: false }, path);
  }
});

test("published packages select core plus the camps that consume them", () => {
  assert.deepEqual(selectScope(["packages/ui/src/button.tsx"]), {
    core: true,
    wafflecamp: true,
    brc: true,
    mobile: false,
  });
  assert.deepEqual(selectScope(["packages/react/src/index.ts"]), {
    core: true,
    wafflecamp: false,
    brc: true,
    mobile: false,
  });
});

test("camp package consumers match the camps' package.json workspace dependencies", () => {
  const root = resolve(here, "../..");
  const workspaceDeps = (dir) => {
    const manifest = JSON.parse(readFileSync(resolve(root, dir, "package.json"), "utf8"));
    // Each section separately: a semver peer range must not hide the same package's workspace link.
    const sections = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
    return [
      ...new Set(
        sections.flatMap((section) =>
          Object.entries(manifest[section] ?? {})
            .filter(([, version]) => String(version).startsWith("workspace:"))
            .map(([name]) => name),
        ),
      ),
    ];
  };
  const packageDirs = Object.fromEntries(
    readdirSync(resolve(root, "packages"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => {
        try {
          const { name } = JSON.parse(readFileSync(resolve(root, "packages", entry.name, "package.json"), "utf8"));
          return [[name, entry.name]];
        } catch {
          return [];
        }
      }),
  );
  const expected = {};
  for (const [camp, dir] of [
    ["wafflecamp", "apps/wafflecamp"],
    ["brc", "apps/brc-pickleball-club"],
    ["mobile", "apps/wafflecamp-mobile"],
  ]) {
    const pending = [...workspaceDeps(dir)];
    const seen = new Set();
    while (pending.length > 0) {
      const name = pending.pop();
      const pkg = packageDirs[name];
      assert.ok(pkg, `${camp} depends on unknown workspace package ${name}`);
      if (seen.has(pkg)) continue;
      seen.add(pkg);
      pending.push(...workspaceDeps(`packages/${pkg}`));
    }
    for (const pkg of seen) expected[pkg] = [...(expected[pkg] ?? []), camp];
  }
  const normalize = (map) =>
    Object.fromEntries(
      Object.entries(map)
        .map(([pkg, camps]) => [pkg, [...camps].sort()])
        .sort(([a], [b]) => a.localeCompare(b)),
    );
  assert.deepEqual(normalize(CAMP_PACKAGE_CONSUMERS), normalize(expected));
});

test("renames preserve the previous path's scope", () => {
  assert.deepEqual(selectScope(["apps/wafflecamp-mobile/src/new.ts", "packages/api-client/src/old.ts"]), {
    core: true,
    wafflecamp: true,
    brc: true,
    mobile: true,
  });
  assert.deepEqual(selectScope(["apps/wafflecamp/src/new.ts", "packages/db/src/old.ts"]), {
    core: true,
    wafflecamp: true,
    brc: false,
    mobile: false,
  });
});
test("empty, malformed, or incomplete detection selects everything", () => {
  for (const paths of [[], null, [null], ["../file"], ["/absolute"], [""]]) assert.deepEqual(selectScope(paths), all);
  // Empty and "." segments would otherwise misclassify (packages//ui -> core only) and skip camp suites.
  for (const path of ["packages//ui/src/button.tsx", "packages/./ui/src/button.tsx", "apps/portal/", "./src/x.ts"])
    assert.deepEqual(selectScope([path]), all, path);
});

test("root documentation updates do not broaden camp-only changes", () => {
  assert.deepEqual(
    selectScope(["apps/wafflecamp/src/page.tsx", "context/evolution/changelog.md", "docs/plans/rollout.md"]),
    { core: false, wafflecamp: true, brc: false, mobile: false },
  );
});

test("mobile-only edits stay isolated while shared contracts check mobile too", () => {
  assert.deepEqual(selectScope(["apps/wafflecamp-mobile/app/index.tsx", "context/evolution/changelog.md"]), {
    core: false,
    wafflecamp: false,
    brc: false,
    mobile: true,
  });
  assert.deepEqual(selectScope(["apps/wafflecamp-mobile/app/index.tsx", "services/api/src/index.ts"]), all);
  assert.deepEqual(selectScope(["docs/mobile.md", "apps/wafflecamp-mobile/lib/old.ts"]), {
    core: false,
    wafflecamp: false,
    brc: false,
    mobile: true,
  });
});

test("files a camp's config reaches outside its own app select that camp", () => {
  const root = resolve(here, "../..");
  const camps = [
    ["wafflecamp", "apps/wafflecamp"],
    ["brc", "apps/brc-pickleball-club"],
    ["mobile", "apps/wafflecamp-mobile"],
  ];
  for (const [camp, dir] of camps) {
    const configs = readdirSync(resolve(root, dir)).filter((name) =>
      /^(?:vitest|vite|next|metro|babel)\.config\.|^tsconfig.*\.json$/.test(name),
    );
    for (const config of configs) {
      const text = readFileSync(resolve(root, dir, config), "utf8");
      for (const [, path] of text.matchAll(/(?:\.\.\/)+((?:packages|services)\/[\w./@-]+)/g)) {
        assert.ok(selectScope([path])[camp], `${dir}/${config} reaches ${path}, which must select ${camp}`);
      }
    }
  }
  assert.ok(Object.hasOwn(CAMP_FILE_CONSUMERS, "packages/portal-infra/src/__test-shims__/server-only.ts"));
  assert.deepEqual(selectScope(["packages/portal-infra/src/__test-shims__/server-only.ts"]), {
    core: true,
    wafflecamp: false,
    brc: true,
    mobile: false,
  });
  assert.deepEqual(selectScope(["packages/portal-infra/src/errors/index.ts"]), {
    core: true,
    wafflecamp: false,
    brc: false,
    mobile: false,
  });
});

test("camp-only PRs still run the root source scanners, which read camp files (playa-0i3qp.11.135)", () => {
  for (const path of [
    "apps/wafflecamp/src/app/(portal)/member/page.tsx",
    "apps/brc-pickleball-club/app/page.tsx",
    "apps/wafflecamp-mobile/app/index.tsx",
  ]) {
    assert.equal(selectScope([path]).core, false, path);
    assert.equal(selectsScannerTests([path]), true, path);
  }
  assert.equal(selectsScannerTests(["apps/wafflecamp/src/page.tsx", "docs/plans/rollout.md"]), true);
});

test("the scanners run whenever core runs, and on malformed or empty input", () => {
  for (const paths of [["apps/portal/src/app/page.tsx"], ["services/api/src/index.ts"], [], null, [null], ["../x"]]) {
    assert.equal(selectsScannerTests(paths), true, JSON.stringify(paths));
  }
});

test("an edit to a scanner's documentation input selects the scanners; other documentation does not", () => {
  for (const path of SCANNER_DOC_INPUTS) {
    assert.equal(selectScope([path]).core, false, path);
    assert.equal(selectsScannerTests([path]), true, path);
  }
  for (const paths of [
    ["docs/plans/rollout.md"],
    ["README.md", "context/evolution/changelog.d/x.md"],
    // Markdown inside a camp app is documentation too (#2523 review).
    ["apps/wafflecamp/README.md"],
    ["apps/brc-pickleball-club/docs/setup.md", "apps/wafflecamp-mobile/README.md"],
  ]) {
    assert.equal(selectsScannerTests(paths), false, JSON.stringify(paths));
  }
});

test("scanner documentation inputs match the inventory script's paths", () => {
  const script = readFileSync(resolve(here, "../canonical-event-consumer-inventory.ts"), "utf8");
  const declared = [...script.matchAll(/export const (?:SCHEMA_)?INVENTORY_PATH = "([^"]+)"/g)].map(([, path]) => path);
  assert.deepEqual([...declared].sort(), [...SCANNER_DOC_INPUTS].sort());
});
