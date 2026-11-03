// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

const workflow = readFileSync(resolve(process.cwd(), ".github/workflows/ci.yml"), "utf8");
const gate = workflow.split("\n  lint:")[0];

async function detect(pages: unknown[], failAfterPages = false) {
  const marker = "          script: |\n";
  const start = gate.indexOf(marker);
  expect(start, "CI gate must use the bundled GitHub API client, without host CLI tools").toBeGreaterThan(-1);
  const script = gate
    .slice(start + marker.length)
    .split("\n")
    .map((line) => line.slice(12))
    .join("\n");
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
    require: createRequire(resolve(process.cwd(), "package.json")),
  });
  expect(iterator).toHaveBeenCalledWith(listFiles, { owner: "owner", repo: "repo", pull_number: 42, per_page: 100 });
  expect(setOutput).toHaveBeenCalledTimes(5);
  const outputs = Object.fromEntries(setOutput.mock.calls);
  return {
    docsOnly: outputs.docs_only,
    scope: { core: outputs.core, wafflecamp: outputs.wafflecamp, brc: outputs.brc, mobile: outputs.mobile },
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

  it("selects camp-only checks from the actual workflow across API pages", async () => {
    const result = await detect([[file("apps/wafflecamp/src/page.tsx")], [file("context/evolution/changelog.md")]]);
    expect(result.docsOnly).toBe(false);
    expect(result.scope).toEqual({ core: false, wafflecamp: true, brc: false, mobile: false });
  });

  it("selects native checks across pages and retains them when native code is renamed into docs", async () => {
    const mobile = await detect([
      [file("apps/wafflecamp-mobile/app/index.tsx")],
      [file("context/evolution/changelog.md")],
    ]);
    expect(mobile.docsOnly).toBe(false);
    expect(mobile.scope).toEqual({ core: false, wafflecamp: false, brc: false, mobile: true });
    const renamed = await detect([
      [{ filename: "docs/example.md", previous_filename: "apps/wafflecamp-mobile/app/index.tsx" }],
    ]);
    expect(renamed.docsOnly).toBe(false);
    expect(renamed.scope).toEqual(mobile.scope);
  });

  it("includes renamed shared contracts and falls back to every consumer on detection failure", async () => {
    const renamed = await detect([
      [{ filename: "apps/wafflecamp/src/page.tsx", previous_filename: "packages/ui/src/page.tsx" }],
    ]);
    // packages/ui is consumed by wafflecamp and brc, not the mobile app.
    expect(renamed.scope).toEqual({ core: true, wafflecamp: true, brc: true, mobile: false });
    const failed = await detect([[file("apps/wafflecamp/src/page.tsx")]], true);
    expect(failed.docsOnly).toBe(false);
    expect(failed.scope).toEqual({ core: true, wafflecamp: true, brc: true, mobile: true });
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
