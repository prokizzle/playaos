import { parse } from "yaml";

import { selectScope, selectsScannerTests } from "./camp-scope.mjs";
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
  ["wafflecamp-mobile", ["app", "lib", "hooks", "stores", "components", "types", "constants"]],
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

// Exercise the actual job conditions: a different job's build cannot supply dist.
function activeUnitSteps(scope, docsOnly = false, eventName = "push", coverage = true) {
  const workflow = parse(readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8"));
  const env = {
    EVENT_NAME: eventName,
    COVERAGE: String(coverage),
    DOCS_ONLY: String(docsOnly),
    CORE: String(scope.core),
    WAFFLECAMP: String(scope.wafflecamp),
    BRC: String(scope.brc),
    MOBILE: String(scope.mobile),
    // ci_gate's scan output defaults to true when unset, as on push and merge_group.
    SCAN: String(scope.scan ?? true),
  };
  return workflow.jobs.test.steps.filter(
    (step) =>
      !step.if ||
      step.if.split(/\s*&&\s*/).every((condition) => {
        const match = /^env\.(\w+)\s*(==|!=)\s*'([^']+)'$/.exec(condition);
        assert.ok(match, `Unsupported unit-job condition: ${condition}`);
        return match[2] === "==" ? env[match[1]] === match[3] : env[match[1]] !== match[3];
      }),
  );
}

for (const app of ["wafflecamp", "brc-pickleball-club"]) {
  test(`${app} camp-only unit job builds dependencies before resolving package exports`, () => {
    for (const paths of [
      [`apps/${app}/app/page.tsx`],
      ["apps/wafflecamp/package.json", "apps/brc-pickleball-club/package.json"],
    ]) {
      const steps = activeUnitSteps(selectScope(paths));
      const testIndex = steps.findIndex((step) => step.run?.includes(`--filter @playa-os/${app} run test`));
      assert.ok(testIndex >= 0, `${app} tests must run for ${paths}`);
      const dependencyIndex = steps.findIndex((step) =>
        step.run?.includes(`--filter @playa-os/${app} run build:dependencies`),
      );
      assert.ok(
        dependencyIndex >= 0 && dependencyIndex < testIndex,
        `${app} tests require a prior dependency build in the unit job`,
      );
      assert.ok(
        !steps.some((step) => step.run === "pnpm build:packages"),
        "camp-only jobs must not rely on a core build",
      );
    }
  });
}

test("core unit jobs supply compiled packages while docs-only jobs skip builds and tests", () => {
  const scope = selectScope(["packages/ui/src/index.ts"]);
  const steps = activeUnitSteps(scope);
  const buildIndex = steps.findIndex((step) => step.run === "pnpm build:packages");
  assert.ok(buildIndex >= 0);
  for (const app of ["wafflecamp", "brc-pickleball-club"]) {
    const testIndex = steps.findIndex((step) => step.run?.includes(`--filter @playa-os/${app} run test`));
    assert.ok(testIndex > buildIndex);
    assert.ok(!steps.some((step) => step.run?.includes(`--filter @playa-os/${app} run build:dependencies`)));
  }
  const docsSteps = activeUnitSteps(scope, true);
  assert.ok(!docsSteps.some((step) => step.run?.includes("pnpm")), "docs-only jobs must not build or test packages");
});

test("mobile-only checks use the native runner and shared changes include it", () => {
  for (const scope of [
    selectScope(["apps/wafflecamp-mobile/app/index.tsx"]),
    selectScope(["services/api/src/index.ts"]),
  ]) {
    const steps = activeUnitSteps(scope);
    assert.ok(steps.some((step) => step.run?.includes("--filter @playa-os/wafflecamp-mobile run test")));
  }
});

test("core Vitest scripts receive bounded worker flags without an argument terminator", () => {
  const steps = activeUnitSteps(selectScope(["packages/ui/src/index.ts"])).filter((step) =>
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
  const scope = selectScope(["packages/db/src/index.ts"]);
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
  for (const paths of [["apps/wafflecamp/src/page.tsx"], ["apps/brc-pickleball-club/app/page.tsx"]]) {
    const steps = activeUnitSteps({ ...selectScope(paths), scan: selectsScannerTests(paths) }, false, "pull_request");
    assert.ok(
      steps.some((step) => step.run?.includes("node scripts/ci/scanner-tests.mjs")),
      `${paths}`,
    );
    assert.ok(!steps.some((step) => step.run === "pnpm build:packages"), `${paths}`);
    assert.ok(!steps.some((step) => step.run?.includes("--changed")), `${paths}`);
  }
  const docs = ["docs/plans/rollout.md"];
  const steps = activeUnitSteps({ ...selectScope(docs), scan: selectsScannerTests(docs) }, false, "pull_request");
  assert.ok(!steps.some((step) => step.run?.includes("node scripts/ci/scanner-tests.mjs")));
});

test("mobile release and native smoke remain explicit manual operations", () => {
  for (const name of ["mobile-release.yml", "mobile-detox-ios.yml"]) {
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
    for (const job of Object.values(workflow.jobs)) {
      assert.equal(job.defaults.run["working-directory"], "apps/wafflecamp-mobile");
      const install = job.steps.find((step) => step.run?.includes("pnpm install"));
      assert.equal(install["working-directory"], ".");
      assert.match(install.run, /--frozen-lockfile/);
    }
  }
});
