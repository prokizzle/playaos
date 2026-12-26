import {
  buildCampRegistry,
  campFileConsumers,
  campPackageConsumers,
  discoverCampApps,
  REPO_ROOT,
} from "./camp-apps.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

function withRepo(files, check) {
  const root = mkdtempSync(join(tmpdir(), "camp-apps-"));
  try {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
    }
    check(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const campApp = (name, scope, kind, extra = {}) => ({
  name: `@playa-os/${name}`,
  private: true,
  playaos: { campConsumer: { scope, kind } },
  ...extra,
});

const fixture = {
  "apps/site/package.json": campApp("site", "site", "web", {
    dependencies: { "@playaos/ui-kit": "workspace:*", next: "16.0.0" },
    devDependencies: { "@playaos/api-client": "workspace:*" },
  }),
  "apps/site/vitest.config.mts":
    'export default { resolve: { alias: { "server-only": "../../packages/portal-infra/src/__test-shims__/server-only.ts" } } };',
  "apps/site/tsconfig.json": '{ "extends": "../../packages/shared/tsconfig/" }',
  "apps/phone/package.json": campApp("phone", "phone", "native", { dependencies: { expo: "57.0.0" } }),
  "apps/portal/package.json": { name: "@playa-os/portal", private: true },
  "apps/notes/README.md": "No package.json here.",
  "packages/ui-kit/package.json": {
    name: "@playaos/ui-kit",
    dependencies: { "@playaos/ui-default": "workspace:*" },
    // A semver peer range must not hide the workspace link above.
    peerDependencies: { "@playaos/ui-default": "^1.0.0" },
  },
  "packages/ui-default/package.json": { name: "@playaos/ui-default", dependencies: { "@playaos/ui": "workspace:^" } },
  "packages/ui/package.json": { name: "@playaos/ui" },
  "packages/api-client/package.json": { name: "@playaos/api-client" },
  "packages/db/package.json": { name: "@playa-os/db" },
};

test("discovers marked apps only, sorted by scope", () => {
  withRepo(fixture, (root) => {
    assert.deepEqual(discoverCampApps(root), [
      { scope: "phone", kind: "native", dir: "apps/phone", name: "@playa-os/phone" },
      { scope: "site", kind: "web", dir: "apps/site", name: "@playa-os/site" },
    ]);
  });
});

test("a checkout with no apps directory, or no marked app, has no camp apps", () => {
  withRepo({ "package.json": { name: "root" } }, (root) => {
    assert.deepEqual(buildCampRegistry(root), { apps: [], packageConsumers: {}, fileConsumers: {} });
  });
  withRepo({ "apps/portal/package.json": { name: "@playa-os/portal", private: true } }, (root) => {
    assert.deepEqual(discoverCampApps(root), []);
  });
});

test("package consumers are transitive over workspace dependencies", () => {
  withRepo(fixture, (root) => {
    assert.deepEqual(campPackageConsumers(root, discoverCampApps(root)), {
      "ui-kit": ["site"],
      "ui-default": ["site"],
      ui: ["site"],
      "api-client": ["site"],
    });
  });
});

test("a workspace dependency outside packages/ is reported, not ignored", () => {
  withRepo(
    {
      ...fixture,
      "apps/site/package.json": campApp("site", "site", "web", { dependencies: { "@x/y": "workspace:*" } }),
    },
    (root) => assert.throws(() => campPackageConsumers(root, discoverCampApps(root)), /@x\/y/),
  );
});

test("file consumers come from the relative paths in each app's config files", () => {
  withRepo(fixture, (root) => {
    assert.deepEqual(campFileConsumers(root, discoverCampApps(root)), {
      "packages/portal-infra/src/__test-shims__/server-only.ts": ["site"],
      "packages/shared/tsconfig": ["site"],
    });
  });
});

test("malformed markers fail loudly", () => {
  const cases = [
    [campApp("bad", "Bad Scope", "web"), /scope/],
    [campApp("bad", "bad", "desktop"), /kind/],
    [{ ...campApp("bad", "bad", "web"), private: false }, /private/],
    [{ ...campApp("bad", "bad", "web"), name: "@playaos/bad" }, /namespace/],
    [{ name: "@playa-os/bad", private: true, playaos: { campConsumer: "web" } }, /object/],
  ];
  for (const [manifest, message] of cases) {
    withRepo({ "apps/bad/package.json": manifest }, (root) => assert.throws(() => discoverCampApps(root), message));
  }
  withRepo({ "apps/bad/package.json": "{ not json" }, (root) =>
    assert.throws(() => discoverCampApps(root), /Cannot read/),
  );
});

test("two apps cannot claim one scope", () => {
  withRepo(
    { "apps/a/package.json": campApp("a", "same", "web"), "apps/b/package.json": campApp("b", "same", "web") },
    (root) => assert.throws(() => discoverCampApps(root), /"same" is claimed by apps\/a and apps\/b/),
  );
});

test("the real checkout's markers are valid and every camp app depends only on known packages", () => {
  const registry = buildCampRegistry(REPO_ROOT);
  for (const app of registry.apps) assert.match(app.dir, /^apps\/[^/]+$/);
});
