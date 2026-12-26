import { parse } from "yaml";

import { discoverCampApps } from "./camp-apps.mjs";
import { selectScope, selectsScannerTests } from "./camp-scope.mjs";
import { planCommands } from "./camp-suites.mjs";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "../..");
const campApps = discoverCampApps(root);

// Build output, dependencies and generated native projects are not the app's own source.
const SKIPPED_DIRECTORIES = new Set([
  "node_modules",
  ".next",
  ".expo",
  ".turbo",
  "dist",
  "build",
  "out",
  "coverage",
  "ios",
  "android",
  "devLogs",
]);
function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return SKIPPED_DIRECTORIES.has(entry.name) ? [] : sourceFiles(path);
    return /\.(?:[cm]?[jt]sx?|css)$/.test(entry.name) ? [path] : [];
  });
}

/** Fails when the app at `directory` reaches past the public @playaos/* contracts (ADR-120). */
function assertPublicContractBoundary(directory, label) {
  const manifest = JSON.parse(readFileSync(resolve(directory, "package.json"), "utf8"));
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
  for (const [name, version] of Object.entries(dependencies)) {
    assert.ok(!name.startsWith("@playa-os/"), `${label} depends on internal package ${name}`);
    if (name.startsWith("@playaos/")) assert.equal(version, "workspace:*", `${name} must resolve from this workspace`);
  }
  for (const path of sourceFiles(directory)) {
    const source = readFileSync(path, "utf8");
    assert.doesNotMatch(source, /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["']@playa-os\//, path);
    if (path.endsWith(".css")) {
      for (const match of source.matchAll(/^\s*@source\s+["'][^"'\n]*node_modules\/(@[^/"'\s]+\/[^/"'\s]+)/gm)) {
        assert.ok(
          Object.hasOwn(dependencies, match[1]),
          `${label} Tailwind source requires direct dependency ${match[1]}`,
        );
      }
    }
  }
}

for (const app of campApps) {
  test(`${app.dir} stays behind the public contract boundary`, () => {
    assertPublicContractBoundary(resolve(root, app.dir), app.dir);
  });
}

test("the boundary check rejects internal dependencies and imports (fixture app)", () => {
  const directory = mkdtempSync(join(tmpdir(), "camp-boundary-"));
  try {
    const write = (path, text) => {
      mkdirSync(dirname(join(directory, path)), { recursive: true });
      writeFileSync(join(directory, path), text);
    };
    write("package.json", JSON.stringify({ dependencies: { "@playaos/ui-kit": "workspace:*" } }));
    write("app/page.tsx", 'import { Card } from "@playaos/ui-kit";\n');
    write("node_modules/x/index.js", 'require("@playa-os/db");\n');
    assertPublicContractBoundary(directory, "fixture");

    write("lib/data.ts", 'export * from "@playa-os/portal-data";\n');
    assert.throws(() => assertPublicContractBoundary(directory, "fixture"), /data\.ts/);
    rmSync(join(directory, "lib"), { recursive: true });

    write("package.json", JSON.stringify({ dependencies: { "@playa-os/db": "workspace:*" } }));
    assert.throws(() => assertPublicContractBoundary(directory, "fixture"), /internal package @playa-os\/db/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

// Reference templates stand in for real camps in the public repository, so they carry no real camp's
// name or domain.
const REAL_CAMP_NAMES = /waffle|pickleball|brcpickleball|black rock city pickleball|example-camp/i;
for (const app of campApps.filter((entry) => entry.scope.endsWith("-template"))) {
  test(`${app.dir} names no real camp`, () => {
    for (const path of sourceFiles(resolve(root, app.dir))) {
      assert.doesNotMatch(readFileSync(path, "utf8"), REAL_CAMP_NAMES, path);
    }
  });
}

test("root Vitest and Biome leave every camp app to its own tooling", () => {
  const vitest = readFileSync(resolve(root, "vitest.config.ts"), "utf8");
  const biome = JSON.parse(readFileSync(resolve(root, "biome.json"), "utf8"));
  for (const app of campApps) {
    assert.ok(vitest.includes(`"${app.dir}/**"`), `vitest.config.ts must exclude ${app.dir}/**`);
    assert.ok(biome.files.includes.includes(`!!${app.dir}`), `biome.json files.includes must exclude !!${app.dir}`);
  }
});

const SITE = { scope: "site", kind: "web", dir: "apps/example-site", name: "@playa-os/example-site" };
const PHONE = { scope: "phone", kind: "native", dir: "apps/example-phone", name: "@playa-os/example-phone" };
const fixtureRegistry = {
  apps: [PHONE, SITE],
  packageConsumers: { ui: ["site"], "api-client": ["site"] },
  fileConsumers: {},
};

// Exercise the actual job conditions: a different job's build cannot supply dist.
function activeSteps(job, scope, docsOnly = false, eventName = "push", coverage = true) {
  const workflow = parse(readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8"));
  const env = {
    EVENT_NAME: eventName,
    COVERAGE: String(coverage),
    DOCS_ONLY: String(docsOnly),
    CORE: String(scope.core),
    CAMPS: JSON.stringify(scope.camps),
    // ci_gate's scan output defaults to true when unset, as on push and merge_group.
    SCAN: String(scope.scan ?? true),
  };
  return workflow.jobs[job].steps.filter(
    (step) =>
      !step.if ||
      step.if.split(/\s*&&\s*/).every((condition) => {
        const match = /^env\.(\w+)\s*(==|!=)\s*'([^']+)'$/.exec(condition);
        assert.ok(match, `Unsupported ${job}-job condition: ${condition}`);
        return match[2] === "==" ? env[match[1]] === match[3] : env[match[1]] !== match[3];
      }),
  );
}
const activeUnitSteps = (...args) => activeSteps("test", ...args);
const campStep = (steps, phase) => steps.findIndex((step) => step.run === `node scripts/ci/camp-suites.mjs ${phase}`);

test("every job runs its camp phase through camp-suites, which reads ci_gate's camps output", () => {
  const workflow = parse(readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8"));
  for (const [job, phase] of [
    ["lint", "lint"],
    ["typecheck", "typecheck"],
    ["test", "test"],
    ["build", "build"],
  ]) {
    assert.equal(workflow.jobs[job].env.CAMPS, `\${{ needs.ci_gate.outputs.camps }}`, job);
    const selected = activeSteps(job, { core: false, camps: ["site"] });
    assert.ok(campStep(selected, phase) >= 0, `${job} must run camp-suites ${phase}`);
    assert.equal(campStep(activeSteps(job, { core: false, camps: [] }), phase), -1, `${job} skips with no camp`);
    assert.equal(campStep(activeSteps(job, { core: true, camps: ["site"] }, true), phase), -1, `${job} docs-only`);
  }
  // No job names a camp app: the registry is the only list, so a checkout without one still runs.
  const text = readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8");
  for (const app of campApps) assert.ok(!text.includes(app.name), `ci.yml names ${app.name}`);
});

test("core typecheck excludes the camp apps through camp-suites", () => {
  const steps = activeSteps("typecheck", { core: true, camps: [] });
  const step = steps.find((entry) => entry.name === "Type check workspace packages");
  assert.match(step.run, /filters="\$\(node scripts\/ci\/camp-suites\.mjs exclude-filters\)"/);
  assert.match(step.run, /set -euo pipefail/);
  assert.match(step.run, /pnpm \$filters -r typecheck/);
});

test("camp-only unit jobs build each web camp's dependencies before its tests, without a core build", () => {
  for (const paths of [
    ["apps/example-site/app/page.tsx"],
    ["apps/example-site/package.json", "apps/example-phone/x.ts"],
  ]) {
    const scope = selectScope(paths, fixtureRegistry);
    const steps = activeUnitSteps(scope);
    assert.ok(campStep(steps, "test") >= 0, `camp tests must run for ${paths}`);
    assert.ok(
      !steps.some((step) => step.run === "pnpm build:packages"),
      "camp-only jobs must not rely on a core build",
    );
    const commands = planCommands("test", [SITE], { coreBuilt: scope.core }).map(({ args }) => args[4]);
    assert.deepEqual(commands, ["build:dependencies", "test"], `${paths}`);
  }
});

test("core unit jobs supply compiled packages while docs-only jobs skip builds and tests", () => {
  const scope = selectScope(["packages/ui/src/index.ts"], fixtureRegistry);
  assert.deepEqual(scope, { core: true, camps: ["site"] });
  const steps = activeUnitSteps(scope);
  const buildIndex = steps.findIndex((step) => step.run === "pnpm build:packages");
  assert.ok(buildIndex >= 0);
  assert.ok(campStep(steps, "test") > buildIndex);
  // The job's CORE=true reaches camp-suites, which then skips the per-app dependency build.
  assert.ok(!planCommands("test", [SITE], { coreBuilt: true }).some(({ args }) => args[4] === "build:dependencies"));
  const docsSteps = activeUnitSteps(scope, true);
  assert.ok(!docsSteps.some((step) => step.run?.includes("pnpm")), "docs-only jobs must not build or test packages");
  assert.equal(campStep(docsSteps, "test"), -1);
});

test("native-only and shared changes run the native camp's tests", () => {
  for (const paths of [["apps/example-phone/app/index.tsx"], ["services/api/src/index.ts"]]) {
    const scope = selectScope(paths, fixtureRegistry);
    assert.ok(scope.camps.includes("phone"), `${paths}`);
    assert.ok(campStep(activeUnitSteps(scope), "test") >= 0, `${paths}`);
  }
});

test("core Vitest scripts receive bounded worker flags without an argument terminator", () => {
  const steps = activeUnitSteps(selectScope(["packages/ui/src/index.ts"], fixtureRegistry)).filter((step) =>
    step.run?.startsWith("pnpm test:"),
  );
  assert.equal(steps.length, 2);
  for (const { run } of steps) {
    const args = run.split(/\s+/);
    assert.ok(!args.includes("--"), "pnpm forwards the terminator literally, hiding Vitest flags");
    assert.ok(args.includes("--pool=forks"));
    assert.ok(args.includes("--maxWorkers=2"));
  }
});

test("pull requests run only affected tests without coverage; main runs the full suite with coverage", () => {
  const scope = selectScope(["packages/db/src/index.ts"], fixtureRegistry);
  const pr = activeUnitSteps(scope, false, "pull_request");
  const changed = pr.filter((step) => step.run?.includes("pnpm test --changed=HEAD^1"));
  assert.equal(changed.length, 1);
  assert.match(changed[0].run, /--passWithNoTests --pool=forks --maxWorkers=2/);
  assert.ok(!pr.some((step) => step.run?.startsWith("pnpm test:coverage")), "PRs skip full coverage");
  assert.ok(pr.some((step) => step.run?.startsWith("pnpm test:application-actions")));
  const scanners = pr.findIndex((step) => step.run?.includes("node scripts/ci/scanner-tests.mjs"));
  assert.ok(scanners > pr.indexOf(changed[0]), "PRs also run tests that read source files from disk");

  const nightly = activeUnitSteps(scope, false, "schedule", false);
  assert.ok(
    nightly.some((step) => step.run === "pnpm test --pool=forks --maxWorkers=2"),
    "nightly runs the full suite",
  );
  assert.ok(!nightly.some((step) => step.run?.startsWith("pnpm test:coverage")), "nightly skips coverage");
  const ci = parse(readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8"));
  const weekday = ci.on.schedule.find((entry) => entry.cron.endsWith("1-6"))?.cron;
  assert.ok(weekday && ci.jobs.test.env.COVERAGE.includes(`'${weekday}'`), "COVERAGE must match the weekday cron");

  const main = activeUnitSteps(scope, false, "push");
  assert.ok(main.some((step) => step.run?.startsWith("pnpm test:coverage")));
  assert.ok(!main.some((step) => step.run?.includes("--changed")), "main never narrows the suite");

  const workflow = parse(readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8"));
  const checkout = workflow.jobs.test.steps.find((step) => step.name === "Checkout");
  assert.ok(checkout.with?.["fetch-depth"] >= 2, "HEAD^1 must be present for --changed");
  // main's full suite runs nightly, not on every merge (ADR-134).
  assert.ok(!Object.hasOwn(workflow.on, "push"), "a per-merge full run would exhaust the hosted minutes");
  assert.ok(workflow.on.schedule?.length > 0, "main must still get a scheduled full run");
});

test("pull requests spend hosted minutes only on CI gate and Lint (ADR-134)", () => {
  const workflow = parse(readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8"));
  for (const job of ["ci_gate", "lint"]) assert.equal(workflow.jobs[job].if, undefined, job);
  // A skipped job reports success to branch protection, so the required names stay valid while
  // `pnpm verify:local` does the work and posts the `Local verify` status.
  for (const job of ["typecheck", "test", "build"]) {
    assert.match(String(workflow.jobs[job].if), /github\.event_name/, `${job} must not run on pull_request`);
    assert.doesNotMatch(String(workflow.jobs[job].if), /== 'pull_request'/, job);
  }
  assert.equal(workflow.jobs.build.if.includes("schedule"), false, "nightly skips the app builds");
});

test("every workflow runs on GitHub-hosted runners", () => {
  for (const name of readdirSync(resolve(root, ".github/workflows")).filter((f) => f.endsWith(".yml"))) {
    const workflow = parse(readFileSync(resolve(root, ".github/workflows", name), "utf8"));
    for (const [id, job] of Object.entries(workflow.jobs)) {
      assert.doesNotMatch(String(job["runs-on"]), /self-hosted/, `${name} ${id}`);
    }
  }
});

test("camp-only PRs run the source scanners without a core build or the affected-test run (playa-0i3qp.11.135)", () => {
  const scoped = (paths) => ({
    ...selectScope(paths, fixtureRegistry),
    scan: selectsScannerTests(paths, fixtureRegistry),
  });
  for (const paths of [["apps/example-site/src/page.tsx"], ["apps/example-phone/app/index.tsx"]]) {
    const steps = activeUnitSteps(scoped(paths), false, "pull_request");
    assert.ok(
      steps.some((step) => step.run?.includes("node scripts/ci/scanner-tests.mjs")),
      `${paths}`,
    );
    assert.ok(!steps.some((step) => step.run === "pnpm build:packages"), `${paths}`);
    assert.ok(!steps.some((step) => step.run?.includes("--changed")), `${paths}`);
  }
  const steps = activeUnitSteps(scoped(["docs/plans/rollout.md"]), false, "pull_request");
  assert.ok(!steps.some((step) => step.run?.includes("node scripts/ci/scanner-tests.mjs")));
});

// Manual native release workflows exist only where the native camp app they build does.
const MANUAL_NATIVE_WORKFLOWS = ["mobile-release.yml", "mobile-detox-ios.yml"].filter((name) =>
  existsSync(resolve(root, ".github/workflows", name)),
);
for (const name of MANUAL_NATIVE_WORKFLOWS) {
  test(`${name} stays an explicit manual operation on a present native camp app`, () => {
    const workflow = parse(readFileSync(resolve(root, ".github/workflows", name), "utf8"));
    assert.deepEqual(Object.keys(workflow.on), ["workflow_dispatch"]);
    assert.equal(workflow.permissions.contents, "read");
    if (name === "mobile-detox-ios.yml") {
      assert.equal(Object.keys(workflow.jobs).length, 1);
      assert.equal(workflow.jobs["detox-ios-smoke"]["runs-on"], "macos-15");
      const steps = workflow.jobs["detox-ios-smoke"].steps;
      const installIndex = steps.findIndex((step) => step.run === "pnpm install --frozen-lockfile");
      const prepareIndex = steps.findIndex((step) => step.run === "pnpm exec detox build-framework-cache");
      const simulatorIndex = steps.findIndex((step) => step.run?.includes("brew install applesimutils"));
      const testIndex = steps.findIndex((step) => step.run?.includes("detox:test:ios"));
      assert.ok(installIndex >= 0 && prepareIndex > installIndex && testIndex > prepareIndex);
      assert.ok(simulatorIndex >= 0 && simulatorIndex < testIndex);
    }
    const nativeDirs = campApps.filter((app) => app.kind === "native").map((app) => app.dir);
    for (const job of Object.values(workflow.jobs)) {
      assert.ok(nativeDirs.includes(job.defaults.run["working-directory"]), `${name} must run in a native camp app`);
      const install = job.steps.find((step) => step.run?.includes("pnpm install"));
      assert.equal(install["working-directory"], ".");
      assert.match(install.run, /--frozen-lockfile/);
    }
  });
}
