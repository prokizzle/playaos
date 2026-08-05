import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * `README.md` is in this package's `files` array, so it ships inside every `@playaos/mcp` tarball
 * and renders on the npmjs.com package page. A false statement here is published, not internal.
 *
 * Two had accumulated by the time PLA-1041 looked (both fixed in that PR):
 *
 *   1. "Published to the official MCP registry as io.github.feeling-mindful/playaos-mcp" — the
 *      submission had never been made; registry search for "playaos" returned zero results.
 *   2. "published to npm automatically when a tag matching `mcp-v*` is pushed" — `publish-mcp.yml`
 *      has no tag trigger at all, so following that instruction did nothing.
 *
 * Both drifted because nothing reads the README. These assertions check the claims that can be
 * mechanically checked against their source of truth, so a third one cannot land silently.
 */

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const readme = readFileSync(resolve(pkgDir, "README.md"), "utf8");
const publishWorkflow = readFileSync(resolve(pkgDir, "../../.github/workflows/publish-mcp.yml"), "utf8");

describe("README claims match their source of truth", () => {
  it("does not describe a tag-triggered publish unless the workflow has one", () => {
    // The `on:` block is everything before the first top-level key that follows it.
    const onBlock = publishWorkflow.slice(publishWorkflow.indexOf("\non:"), publishWorkflow.indexOf("\nconcurrency:"));
    const workflowHasTagTrigger = /^\s+tags:/m.test(onBlock);
    // Matches the *instruction*, not prose about tags — the README legitimately mentions tags in
    // order to say there is no tag trigger, and a looser pattern flags that denial as the bug.
    // `git tag mcp-v…` is the copy-pasteable command; "published … when a tag" is the assertion.
    const readmeClaimsTagTrigger = /git tag\s+mcp-v/i.test(readme) || /published[^.\n]*when a tag/i.test(readme);

    expect(
      readmeClaimsTagTrigger && !workflowHasTagTrigger,
      "README describes a tag-triggered publish that publish-mcp.yml does not implement",
    ).toBe(false);
  });

  it("does not claim the server is already listed in the MCP registry", () => {
    // Verified absent 2026-08-05: registry search for "playaos" returns count 0 while control
    // queries return results. Publishing needs an interactive `mcp-publisher login github` that
    // has not been run, and nothing in .github/ automates it — so this claim cannot become true
    // as a side effect of merging. Flip this test deliberately once the submission lands.
    expect(readme).not.toMatch(/^Published to the \[official MCP registry\]/m);
  });

  it("points at the same remote URL that server.json declares", () => {
    const server = JSON.parse(readFileSync(resolve(pkgDir, "server.json"), "utf8")) as {
      remotes?: { url?: string }[];
    };
    const url = server.remotes?.[0]?.url;
    expect(url, "server.json must declare a remote for this check to mean anything").toBeTruthy();
    expect(readme, "README documents a hosted endpoint that server.json does not declare").toContain(url as string);
  });
});
