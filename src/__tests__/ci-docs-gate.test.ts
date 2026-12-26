// @vitest-environment node

import { describe, expect, it, vi } from "vitest";
import { parse } from "yaml";

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

const workflow = readFileSync(resolve(process.cwd(), ".github/workflows/ci.yml"), "utf8");
const gate = workflow.split("\n  lint:")[0];

// Structured view of the workflow so assertions survive YAML reformatting
// (indentation, quoting, line-splitting, extra sibling keys).
interface WorkflowStep {
  id?: unknown;
  name?: unknown;
  if?: unknown;
  with?: { script?: unknown };
}
interface WorkflowJob {
  env?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
  steps?: WorkflowStep[];
}
const parsedWorkflow = parse(workflow) as {
  on?: Record<string, { types?: unknown } | null>;
  jobs?: Record<string, WorkflowJob | undefined>;
};
const ciGate = parsedWorkflow.jobs?.ci_gate;
const detectStep = ciGate?.steps?.find((step) => step.id === "docs_only");
// Collapse whitespace and canonicalize quotes, so a re-wrapped or re-quoted ${{ }} expression
// ('false' vs "false") still matches.
const normalizeExpr = (value: unknown) =>
  typeof value === "string" ? value.replace(/\s+/g, "").replace(/"/g, "'") : value;

// A fixed camp registry, so detection is tested the same way whether or not this checkout has any
// camp app (scripts/ci/camp-apps.mjs discovers the real ones; camp-scope.test.mjs covers them).
const FIXTURE_REGISTRY = {
  apps: [
    { scope: "phone", kind: "native", dir: "apps/example-phone", name: "@playa-os/example-phone" },
    { scope: "site", kind: "web", dir: "apps/example-site", name: "@playa-os/example-site" },
  ],
  packageConsumers: { ui: ["site"], "api-client": ["site"] },
  fileConsumers: {},
};
const SCOPE_MODULE = "./scripts/ci/camp-scope.mjs";
const realRequire = createRequire(resolve(process.cwd(), "package.json"));

type Registry = typeof FIXTURE_REGISTRY;
interface CampScopeModule {
  selectScope: (paths: unknown, registry?: Registry) => unknown;
  selectsScannerTests: (paths: unknown, registry?: Registry) => unknown;
}
// The workflow's own `require` of the selector, with the fixture registry bound in. `registry: null`
// keeps the real module and therefore the camp apps on disk.
function requireWith(registry: Registry | null) {
  return (id: string) => {
    const module = realRequire(id) as CampScopeModule;
    if (id !== SCOPE_MODULE || registry === null) return module;
    return {
      ...module,
      selectScope: (paths: unknown) => module.selectScope(paths, registry),
      selectsScannerTests: (paths: unknown) => module.selectsScannerTests(paths, registry),
    };
  };
}

async function detect(pages: unknown[], failAfterPages = false, registry: Registry | null = FIXTURE_REGISTRY) {
  const script = detectStep?.with?.script;
  expect(typeof script, "CI gate must use the bundled GitHub API client, without host CLI tools").toBe("string");
  const setOutput = vi.fn();
  const warning = vi.fn();
  const listFiles = vi.fn();
  const iterator = vi.fn(async function* () {
    for (const data of pages) yield { data };
    if (failAfterPages) throw new Error("GitHub API unavailable");
  });
  await runInNewContext(`(async () => { ${script} })()`, {
    github: { rest: { pulls: { listFiles } }, paginate: { iterator } },
    context: { repo: { owner: "owner", repo: "repo" }, issue: { number: 42 } },
    core: { setOutput, warning },
    require: requireWith(registry),
  });
  expect(iterator).toHaveBeenCalledWith(listFiles, { owner: "owner", repo: "repo", pull_number: 42, per_page: 100 });
  expect(setOutput).toHaveBeenCalledTimes(4);
  const outputs = Object.fromEntries(setOutput.mock.calls);
  expect(typeof outputs.camps, "camps is a JSON array the jobs pass to camp-suites.mjs").toBe("string");
  return {
    docsOnly: outputs.docs_only,
    scan: outputs.scan,
    scope: { core: outputs.core, camps: JSON.parse(outputs.camps) as string[] },
    warning,
  };
}

const file = (filename: string) => ({ filename });

describe("docs-only CI gate", () => {
  it("uses a bundled API action and forces main pushes through full CI", () => {
    expect(gate).toContain("contents: read");
    expect(gate).toMatch(/uses: actions\/github-script@[a-f0-9]{40}/);
    expect(gate).not.toContain("gh api");
    expect(gate).not.toContain("jq");
    expect(gate).toContain("github.event_name == 'pull_request' && steps.docs_only.outputs.docs_only == 'true'");
    expect(gate).toContain("continue-on-error: true");
  });

  it("reports required checks on merge-queue builds and runs every suite there (ADR-131)", () => {
    // Without the trigger, a merge group waits forever on checks that never run.
    expect(parsedWorkflow.on?.merge_group, "ci.yml must declare a merge_group trigger").toBeDefined();
    expect(Array.isArray(parsedWorkflow.on?.merge_group?.types)).toBe(true);
    expect(parsedWorkflow.on?.merge_group?.types).toContain("checks_requested");
    expect(ciGate, "ci.yml must define the ci_gate job").toBeDefined();
    expect(detectStep, "ci_gate must have a step with id docs_only").toBeDefined();
    // A merge group has no PR diff: detection must not run there, and an unset step output
    // must select the suite rather than skip it.
    expect(normalizeExpr(detectStep?.if)).toBe("github.event_name=='pull_request'");
    for (const suite of ["core", "scan"]) {
      expect(normalizeExpr(ciGate?.outputs?.[suite])).toBe(`\${{steps.docs_only.outputs.${suite}!='false'}}`);
    }
    // Unset camps (no detection) means every camp app the checkout has.
    expect(normalizeExpr(ciGate?.outputs?.camps)).toBe(`\${{steps.docs_only.outputs.camps||'ALL'}}`);
    expect(Object.keys(ciGate?.outputs ?? {}).sort()).toEqual(["camps", "core", "docs_only", "scan"]);
  });

  it("selects camp-only checks from the actual workflow across API pages", async () => {
    const result = await detect([[file("apps/example-site/src/page.tsx")], [file("context/evolution/changelog.md")]]);
    expect(result.docsOnly).toBe(false);
    expect(result.scope).toEqual({ core: false, camps: ["site"] });
    // The root source scanners read camp files, so they still run (playa-0i3qp.11.135).
    expect(result.scan).toBe(true);
  });

  it("runs the source scanners for an edit to the event inventory TSV alone, so it is not docs-only", async () => {
    const result = await detect([[file("docs/plans/canonical-event-consumer-inventory.tsv")]]);
    expect(result.docsOnly).toBe(false);
    expect(result.scan).toBe(true);
    expect(result.scope).toEqual({ core: false, camps: [] });
  });

  it("keeps other documentation docs-only, with no scanner run", async () => {
    const result = await detect([
      [file("docs/plans/rollout.md"), file("README.md"), file("apps/example-site/README.md")],
    ]);
    expect(result.docsOnly).toBe(true);
    expect(result.scan).toBe(false);
  });

  it("runs the disk-reading tests on a camp-only PR, not only when core runs", () => {
    const step = parsedWorkflow.jobs?.test?.steps?.find(
      (entry) => entry.name === "Run tests that read source files from disk",
    );
    expect(normalizeExpr(step?.if)).toBe("env.DOCS_ONLY!='true'&&env.SCAN=='true'&&env.EVENT_NAME=='pull_request'");
    expect(normalizeExpr(parsedWorkflow.jobs?.test?.env?.SCAN)).toBe(`\${{needs.ci_gate.outputs.scan}}`);
  });

  it("selects native checks across pages and retains them when native code is renamed into docs", async () => {
    const mobile = await detect([[file("apps/example-phone/app/index.tsx")], [file("context/evolution/changelog.md")]]);
    expect(mobile.docsOnly).toBe(false);
    expect(mobile.scope).toEqual({ core: false, camps: ["phone"] });
    const renamed = await detect([
      [{ filename: "docs/example.md", previous_filename: "apps/example-phone/app/index.tsx" }],
    ]);
    expect(renamed.docsOnly).toBe(false);
    expect(renamed.scope).toEqual(mobile.scope);
  });

  it("includes renamed shared contracts and falls back to every consumer on detection failure", async () => {
    const renamed = await detect([
      [{ filename: "apps/example-phone/app/page.tsx", previous_filename: "packages/ui/src/page.tsx" }],
    ]);
    // packages/ui is consumed by the web fixture only; the phone app is selected by its own path.
    expect(renamed.scope).toEqual({ core: true, camps: ["phone", "site"] });
    const failed = await detect([[file("apps/example-site/src/page.tsx")]], true);
    expect(failed.docsOnly).toBe(false);
    expect(failed.scope).toEqual({ core: true, camps: ["phone", "site"] });
  });

  it("selects the camp apps on disk through the workflow's own require, and only those", async () => {
    const discovered = (realRequire("./scripts/ci/camp-apps.mjs") as { discoverCampApps: () => { scope: string }[] })
      .discoverCampApps()
      .map((app) => app.scope);
    const failed = await detect([[file("README.md")]], true, null);
    expect(failed.scope).toEqual({ core: true, camps: discovered });
    // A camp app this checkout does not have is just another directory under apps/.
    const absent = await detect([[file("apps/not-a-camp-here/src/page.tsx")]], false, null);
    expect(absent.scope).toEqual({ core: true, camps: [] });
  });

  it("accepts docs and Markdown across API pages", async () => {
    expect(
      (await detect([[file("docs/guide.mdx"), file("README.md")], [file("context/intent/project-intent.md")]]))
        .docsOnly,
    ).toBe(true);
  });

  it.each(["src/app/page.tsx", ".github/workflows/ci.yml", "llms.txt", "guide.mdx"])(
    "runs full CI for %s",
    async (path) => {
      expect((await detect([[file("README.md")], [file(path)]])).docsOnly).toBe(false);
    },
  );

  it.each([
    { filename: "docs/guide.md", previous_filename: "src/page.tsx" },
    { filename: "src/page.tsx", previous_filename: "docs/guide.md" },
  ])("checks both sides of a rename: $filename", async (renamed) => {
    expect((await detect([[renamed]])).docsOnly).toBe(false);
  });

  it("allows renames between documentation paths", async () => {
    expect((await detect([[{ filename: "docs/new.md", previous_filename: "README.md" }]])).docsOnly).toBe(true);
  });

  it("runs full CI when the API fails after a documentation page", async () => {
    const result = await detect([[file("README.md")]], true);
    expect(result.docsOnly).toBe(false);
    expect(result.warning).toHaveBeenCalled();
  });

  const malformedPages: unknown[][] = [
    [],
    [[]],
    [null],
    [[null]],
    [[{}]],
    [[file("")]],
    [[{ filename: "README.md", previous_filename: 3 }]],
  ];
  it.each(malformedPages.map((pages) => ({ pages })))(
    "runs full CI for empty or malformed results: $pages",
    async ({ pages }) => {
      expect((await detect(pages)).docsOnly).toBe(false);
    },
  );

  it("runs full CI at the API's 3,000-file truncation boundary", async () => {
    const page = Array.from({ length: 100 }, () => file("docs/guide.md"));
    expect((await detect(Array.from({ length: 30 }, () => page))).docsOnly).toBe(false);
    expect((await detect([...Array.from({ length: 29 }, () => page), page.slice(1)])).docsOnly).toBe(true);
  });
});
