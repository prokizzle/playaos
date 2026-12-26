import { discoverCampApps } from "./camp-apps.mjs";
import { excludeFilters, parseCamps, planCommands, selectApps } from "./camp-suites.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { test } from "node:test";

const script = resolve(import.meta.dirname, "camp-suites.mjs");
const site = { scope: "site", kind: "web", dir: "apps/example-site", name: "@playa-os/example-site" };
const phone = { scope: "phone", kind: "native", dir: "apps/example-phone", name: "@playa-os/example-phone" };
const scripts = (commands) => commands.map(({ args }) => `${args[2]} ${args.slice(4).join(" ")}`);

test("CAMPS selects the named scopes; ALL, empty or unreadable selects every app present", () => {
  for (const value of [undefined, "", "ALL", "not json", "{}", "[1]", '"site"']) {
    assert.equal(parseCamps(value), null, String(value));
    assert.deepEqual(selectApps([site, phone], value), [site, phone], String(value));
  }
  assert.deepEqual(selectApps([site, phone], '["phone"]'), [phone]);
  assert.deepEqual(selectApps([site, phone], "[]"), []);
  // A scope with no app in this checkout (a deleted camp) selects nothing.
  assert.deepEqual(selectApps([site], '["retired"]'), []);
});

test("web apps build their own dependencies only when core did not", () => {
  assert.deepEqual(scripts(planCommands("test", [site])), [
    "@playa-os/example-site build:dependencies",
    "@playa-os/example-site test",
  ]);
  assert.deepEqual(scripts(planCommands("test", [site], { coreBuilt: true })), ["@playa-os/example-site test"]);
  assert.deepEqual(scripts(planCommands("lint", [site])), ["@playa-os/example-site lint"]);
  assert.deepEqual(scripts(planCommands("all", [site])), [
    "@playa-os/example-site build:dependencies",
    "@playa-os/example-site typecheck",
    "@playa-os/example-site test",
    "@playa-os/example-site build",
  ]);
});

test("native apps test with coverage and two workers, and build after the Expo check", () => {
  assert.deepEqual(scripts(planCommands("test", [phone])), ["@playa-os/example-phone test --coverage --maxWorkers=2"]);
  assert.deepEqual(scripts(planCommands("build", [phone])), [
    "@playa-os/example-phone check:expo",
    "@playa-os/example-phone build",
  ]);
  assert.deepEqual(scripts(planCommands("all", [phone], { coreBuilt: true })), [
    "@playa-os/example-phone typecheck",
    "@playa-os/example-phone test --coverage --maxWorkers=2",
    "@playa-os/example-phone check:expo",
    "@playa-os/example-phone build",
  ]);
});

test("every command fails when its filter matches nothing, and never runs the core package build", () => {
  for (const phase of ["lint", "typecheck", "test", "build", "all"]) {
    for (const { args } of planCommands(phase, [site, phone])) {
      assert.deepEqual(args.slice(0, 2), ["--fail-if-no-match", "--filter"]);
      assert.ok(!args.includes("build:packages"));
    }
  }
  assert.throws(() => planCommands("deploy", [site]), /Unknown phase/);
});

test("exclude-filters names every app present, whatever CAMPS selects", () => {
  assert.deepEqual(excludeFilters([site, phone]), [
    "--filter",
    "!@playa-os/example-site",
    "--filter",
    "!@playa-os/example-phone",
  ]);
  assert.deepEqual(excludeFilters([]), []);
  const printed = execFileSync(process.execPath, [script, "exclude-filters"], {
    encoding: "utf8",
    env: { ...process.env, CAMPS: "[]" },
  }).trim();
  assert.equal(printed, excludeFilters(discoverCampApps()).join(" "));
});

test("--dry-run lists this checkout's camp commands without running them", () => {
  const output = execFileSync(process.execPath, [script, "all", "--dry-run"], {
    encoding: "utf8",
    env: { ...process.env, CAMPS: "ALL", CORE: "false" },
  });
  const apps = discoverCampApps();
  if (apps.length === 0) assert.match(output, /no camp app selected/);
  for (const app of apps) assert.ok(output.includes(`--filter ${app.name} run typecheck`), app.name);
  const none = execFileSync(process.execPath, [script, "test", "--dry-run"], {
    encoding: "utf8",
    env: { ...process.env, CAMPS: "[]" },
  });
  assert.match(none, /no camp app selected/);
});
