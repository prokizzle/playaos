// Runs the camp consumer apps' own suites, one phase at a time.
//
//   node scripts/ci/camp-suites.mjs <phase> [--dry-run]
//
// Phases: lint, typecheck, test, build, all (typecheck + test + build, what local verify runs),
// and exclude-filters, which prints the `--filter !<package>` arguments that keep every present
// camp app out of the core `pnpm -r typecheck`.
//
// Inputs (environment):
//   CAMPS  JSON array of camp scopes to run (ci_gate's `camps` output). "ALL", empty or anything
//          that is not an array of strings runs every camp app present. Scopes with no app in
//          this checkout are ignored.
//   CORE   "true" when the job already ran `pnpm build:packages`. Otherwise web apps build their
//          own workspace dependencies first (`build:dependencies`).
//
// The apps come from scripts/ci/camp-apps.mjs, so a checkout without a camp app runs nothing for it.
import { discoverCampApps } from "./camp-apps.mjs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const PHASES = ["lint", "typecheck", "test", "build", "all"];

/** The scopes CAMPS names, or null for "every camp app present". */
export function parseCamps(value) {
  if (!value || value === "ALL") return null;
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((scope) => typeof scope === "string")) return parsed;
  } catch {
    // Fall through: an unreadable selection runs everything.
  }
  return null;
}

export function selectApps(apps, campsValue) {
  const scopes = parseCamps(campsValue);
  return scopes === null ? apps : apps.filter((app) => scopes.includes(app.scope));
}

const run = (app, script, ...extra) => ({
  label: `${app.scope} ${script}`,
  args: ["--fail-if-no-match", "--filter", app.name, "run", script, ...extra],
});

function webPhase(app, phase, coreBuilt) {
  const scripts = phase === "all" ? ["typecheck", "test", "build"] : [phase];
  const dependencies = phase !== "lint" && !coreBuilt ? [run(app, "build:dependencies")] : [];
  return [...dependencies, ...scripts.map((script) => run(app, script))];
}

function nativePhase(app, phase) {
  const test = run(app, "test", "--coverage", "--maxWorkers=2");
  const build = [run(app, "check:expo"), run(app, "build")];
  switch (phase) {
    case "lint":
      return [run(app, "lint")];
    case "typecheck":
      return [run(app, "typecheck")];
    case "test":
      return [test];
    case "build":
      return build;
    default:
      return [run(app, "typecheck"), test, ...build];
  }
}

/** The pnpm invocations a phase runs, in order: `[{ label, args }]`. */
export function planCommands(phase, apps, { coreBuilt = false } = {}) {
  if (!PHASES.includes(phase)) throw new Error(`Unknown phase "${phase}"; expected one of ${PHASES.join(", ")}`);
  return apps.flatMap((app) => (app.kind === "native" ? nativePhase(app, phase) : webPhase(app, phase, coreBuilt)));
}

/** Arguments that exclude every present camp app from a recursive pnpm run. */
export function excludeFilters(apps) {
  return apps.flatMap((app) => ["--filter", `!${app.name}`]);
}

function main(argv, env) {
  const [phase, ...flags] = argv;
  const apps = discoverCampApps();
  if (phase === "exclude-filters") {
    process.stdout.write(`${excludeFilters(apps).join(" ")}\n`);
    return 0;
  }
  const commands = planCommands(phase, selectApps(apps, env.CAMPS), { coreBuilt: env.CORE === "true" });
  if (commands.length === 0) {
    process.stdout.write(`camp-suites: no camp app selected for ${phase}.\n`);
    return 0;
  }
  for (const { label, args } of commands) {
    process.stdout.write(`\n==> ${label}: pnpm ${args.join(" ")}\n`);
    if (flags.includes("--dry-run")) continue;
    try {
      execFileSync("pnpm", args, { stdio: "inherit" });
    } catch (error) {
      process.stderr.write(`camp-suites: FAILED at ${label}\n`);
      return typeof error.status === "number" && error.status > 0 ? error.status : 1;
    }
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2), process.env);
}
