import { campRegistry } from "./camp-apps.mjs";
import { SCANNER_DOC_INPUTS, selectScope, selectsScannerTests } from "./camp-scope.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// A fixed registry, so classification is tested the same way whether or not this checkout has
// any camp app. camp-apps.test.mjs covers how the real registry is discovered.
const registry = {
  apps: [
    { scope: "mobile-app", kind: "native", dir: "apps/example-mobile", name: "@playa-os/example-mobile" },
    { scope: "shop", kind: "web", dir: "apps/example-shop", name: "@playa-os/example-shop" },
    { scope: "site", kind: "web", dir: "apps/example-site", name: "@playa-os/example-site" },
  ],
  packageConsumers: {
    "api-client": ["shop", "site"],
    react: ["site"],
    ui: ["shop", "site"],
  },
  fileConsumers: {
    "packages/portal-infra/src/__test-shims__/server-only.ts": ["site"],
    "packages/shared/tsconfig": ["mobile-app"],
  },
};
const select = (paths) => selectScope(paths, registry);
const scans = (paths) => selectsScannerTests(paths, registry);
const all = { core: true, camps: ["mobile-app", "shop", "site"] };
const coreOnly = { core: true, camps: [] };

test("camp edits select only their own app", () => {
  assert.deepEqual(select(["apps/example-site/app/page.tsx"]), { core: false, camps: ["site"] });
  assert.deepEqual(select(["apps/example-shop/lib/cart.ts"]), { core: false, camps: ["shop"] });
});

test("mixed app edits select both camps, in registry order", () => {
  assert.deepEqual(select(["apps/example-site/package.json", "apps/example-shop/lib/auth.ts"]), {
    core: false,
    camps: ["shop", "site"],
  });
});

test("an app directory sharing a camp's prefix is not that camp", () => {
  assert.deepEqual(select(["apps/example-site-admin/app/page.tsx"]), coreOnly);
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
    assert.deepEqual(select([path]), all, path);
  }
});

test("non-camp app, internal package and backend edits run only core", () => {
  for (const path of [
    "apps/portal/src/app/member/layout.tsx",
    "packages/db/src/queries/events.ts",
    "packages/portal-data/src/members/event-readiness.ts",
    "packages/mcp/src/index.ts",
    "packages/embed-sdk/src/index.ts",
    "services/ai/src/index.ts",
    "src/app/(marketing)/page.tsx",
    "supabase/migrations/20261101000000_example.sql",
    "scripts/export-openapi.ts",
    // Names that collide with Object.prototype members must not be read as consumer lists.
    "packages/toString/src/index.ts",
    "packages/constructor/src/index.ts",
  ]) {
    assert.deepEqual(select([path]), coreOnly, path);
  }
});

test("a path under a camp app this checkout does not have selects core (a PR that deletes it)", () => {
  assert.deepEqual(select(["apps/retired-camp/app/page.tsx"]), coreOnly);
  assert.deepEqual(selectScope(["apps/retired-camp/app/page.tsx"], { ...registry, apps: [] }), coreOnly);
});

test("published packages select core plus the camps that consume them", () => {
  assert.deepEqual(select(["packages/ui/src/button.tsx"]), { core: true, camps: ["shop", "site"] });
  assert.deepEqual(select(["packages/react/src/index.ts"]), { core: true, camps: ["site"] });
});

test("files a camp's config reaches outside its own app select that camp", () => {
  assert.deepEqual(select(["packages/portal-infra/src/__test-shims__/server-only.ts"]), {
    core: true,
    camps: ["site"],
  });
  // A directory reference covers the files under it.
  assert.deepEqual(select(["packages/shared/tsconfig/base.json"]), { core: true, camps: ["mobile-app"] });
  assert.deepEqual(select(["packages/portal-infra/src/errors/index.ts"]), coreOnly);
  assert.deepEqual(select(["packages/shared/tsconfig-old/base.json"]), coreOnly);
});

test("renames preserve the previous path's scope", () => {
  assert.deepEqual(select(["apps/example-mobile/src/new.ts", "packages/api-client/src/old.ts"]), all);
  assert.deepEqual(select(["apps/example-site/src/new.ts", "packages/db/src/old.ts"]), {
    core: true,
    camps: ["site"],
  });
});

test("empty, malformed, or incomplete detection selects everything present", () => {
  for (const paths of [[], null, [null], ["../file"], ["/absolute"], [""]]) assert.deepEqual(select(paths), all);
  // Empty and "." segments would otherwise misclassify (packages//ui -> core only) and skip camp suites.
  for (const path of ["packages//ui/src/button.tsx", "packages/./ui/src/button.tsx", "apps/portal/", "./src/x.ts"])
    assert.deepEqual(select([path]), all, path);
  // With no camp app present, "everything" is core alone.
  assert.deepEqual(selectScope([], { apps: [], packageConsumers: {}, fileConsumers: {} }), coreOnly);
});

test("root documentation updates do not broaden camp-only changes", () => {
  assert.deepEqual(
    select(["apps/example-site/src/page.tsx", "context/evolution/changelog.md", "docs/plans/rollout.md"]),
    { core: false, camps: ["site"] },
  );
});

test("native-only edits stay isolated while shared contracts check native apps too", () => {
  assert.deepEqual(select(["apps/example-mobile/app/index.tsx", "context/evolution/changelog.md"]), {
    core: false,
    camps: ["mobile-app"],
  });
  assert.deepEqual(select(["apps/example-mobile/app/index.tsx", "services/api/src/index.ts"]), all);
  assert.deepEqual(select(["docs/mobile.md", "apps/example-mobile/lib/old.ts"]), {
    core: false,
    camps: ["mobile-app"],
  });
});

test("with no registry argument, selection uses the camp apps discovered in this checkout", () => {
  const discovered = campRegistry().apps.map((app) => app.scope);
  assert.deepEqual(selectScope([]), { core: true, camps: discovered });
  assert.deepEqual(selectScope(["package.json"]), { core: true, camps: discovered });
  assert.deepEqual(selectScope(["apps/portal/src/app/page.tsx"]), coreOnly);
  for (const app of campRegistry().apps) {
    assert.deepEqual(selectScope([`${app.dir}/README-not-docs.ts`]), { core: false, camps: [app.scope] }, app.dir);
  }
});

test("camp-only PRs still run the root source scanners, which read camp files (playa-0i3qp.11.135)", () => {
  for (const path of [
    "apps/example-site/app/(portal)/member/page.tsx",
    "apps/example-shop/app/page.tsx",
    "apps/example-mobile/app/index.tsx",
  ]) {
    assert.equal(select([path]).core, false, path);
    assert.equal(scans([path]), true, path);
  }
  assert.equal(scans(["apps/example-site/src/page.tsx", "docs/plans/rollout.md"]), true);
});

test("the scanners run whenever core runs, and on malformed or empty input", () => {
  for (const paths of [["apps/portal/src/app/page.tsx"], ["services/api/src/index.ts"], [], null, [null], ["../x"]]) {
    assert.equal(scans(paths), true, JSON.stringify(paths));
  }
});

test("an edit to a scanner's documentation input selects the scanners; other documentation does not", () => {
  for (const path of SCANNER_DOC_INPUTS) {
    assert.equal(select([path]).core, false, path);
    assert.equal(scans([path]), true, path);
  }
  for (const paths of [
    ["docs/plans/rollout.md"],
    ["README.md", "context/evolution/changelog.d/x.md"],
    // Markdown inside a camp app is documentation too (#2523 review).
    ["apps/example-site/README.md"],
    ["apps/example-shop/docs/setup.md", "apps/example-mobile/README.md"],
  ]) {
    assert.equal(scans(paths), false, JSON.stringify(paths));
  }
});

test("scanner documentation inputs match the inventory script's paths", () => {
  const script = readFileSync(resolve(here, "../canonical-event-consumer-inventory.ts"), "utf8");
  const declared = [...script.matchAll(/export const (?:SCHEMA_)?INVENTORY_PATH = "([^"]+)"/g)].map(([, path]) => path);
  assert.deepEqual([...declared].sort(), [...SCANNER_DOC_INPUTS].sort());
});
