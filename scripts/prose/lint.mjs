#!/usr/bin/env node
/**
 * Lints reviewer-facing prose (PLA-1051).
 *
 * Renders the TSX policy pages to markdown first — Vale pointed at the source would lint JSX
 * attributes and class names alongside the sentences — then runs Vale over those plus the
 * connector docs an app-directory reviewer reads.
 *
 * Scope is deliberately narrow. `docs/` holds 250+ files of internal notes and ADRs; linting
 * them would bury the findings that matter.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = mkdtempSync(join(tmpdir(), "playaos-prose-"));

const render = spawnSync("npx", ["vitest", "run", "--config", "scripts/prose/vitest.config.ts"], {
  stdio: "inherit",
  env: { ...process.env, PROSE_OUT: out },
});
if (render.status !== 0) {
  console.error("\nFailed to render the policy pages; Vale has nothing to lint.");
  process.exit(render.status ?? 1);
}

const vale = spawnSync(
  "vale",
  [
    join(out, "privacy.md"),
    join(out, "terms.md"),
    "docs/connectors/chatgpt.md",
    "docs/connectors/claude.md",
    "docs/connectors/README.md",
    "docs/connectors/reviewer-test-cases.md",
  ],
  { stdio: "inherit" },
);

if (vale.error) {
  console.error("\nVale is not installed. See https://vale.sh/docs/install — then run `vale sync`.");
  process.exit(1);
}
process.exit(vale.status ?? 0);
