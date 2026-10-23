import { describe, expect, it } from "vitest";

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * Every `sendPush()` call must pass `orgId` (PLAYA-OS-PORTAL-3).
 *
 * `orgId` is optional on `SendPushOptions`, and when it is omitted `sendPush` falls back to
 * `getDefaultOrgId()` — which returns the FIRST organization in the table and logs an error. In a
 * multi-tenant install that writes the notification_log row against the wrong camp, so the
 * intended recipient never sees it and an unrelated camp's audit trail gains a row that is not
 * theirs. It is silent: the fallback logs, but the call itself succeeds.
 *
 * This has now been fixed three times in three places — shift actions (#1205), application
 * actions (#1585), and scheduling/booking.ts — each time as a fresh discovery from a Sentry
 * issue. A static sweep is what stops the fourth.
 *
 * Static analysis over tracked sources, so it needs no database and no running app. The
 * alternative (a unit test per call site) would need every caller's DB fixtures and would still
 * miss the next new call site, which is the actual failure mode.
 */

function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    try {
      execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8" });
      return execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, encoding: "utf8" }).trim();
    } catch {
      dir = dirname(dir);
    }
  }
  throw new Error("Could not locate the repository root");
}

/** `sendPush({ … })` call sites, with the object literal they were given. */
function sendPushCallSites(): { file: string; line: number; options: string }[] {
  const root = repoRoot();
  const tracked = execFileSync("git", ["ls-files", "-z", "*.ts", "*.tsx"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    // Tests may legitimately call sendPush without orgId while asserting the fallback, and
    // push.ts is the definition rather than a call site.
    .filter((f) => !/\.test\.tsx?$/.test(f) && !f.endsWith("notifications/push.ts"))
    // Camp apps own independent notification adapters, including Wafflecamp's frozen legacy
    // sendPush. They cannot import this privileged helper: camp-boundaries.test.mjs enforces
    // the public-contract boundary. Do not confuse the same function name with this contract.
    .filter((f) => !f.startsWith("apps/wafflecamp/") && !f.startsWith("apps/brc-pickleball-club/"));

  const sites: { file: string; line: number; options: string }[] = [];
  for (const file of tracked) {
    const src = readFileSync(resolve(root, file), "utf8");
    if (!src.includes("sendPush(")) continue;

    const re = /sendPush\(\s*\{/g;
    let match: RegExpExecArray | null;
    // biome-ignore lint/suspicious/noAssignInExpressions: standard exec loop
    while ((match = re.exec(src)) !== null) {
      // Walk to the matching close brace so nested objects (e.g. `data: { … }`) are included
      // rather than truncating the literal at the first `}`.
      const start = src.indexOf("{", match.index);
      let depth = 0;
      let end = start;
      while (end < src.length) {
        if (src[end] === "{") depth++;
        else if (src[end] === "}" && --depth === 0) break;
        end++;
      }
      sites.push({
        file,
        line: src.slice(0, match.index).split("\n").length,
        options: src.slice(start, end + 1),
      });
    }
  }
  return sites;
}

describe("sendPush org scoping", () => {
  const sites = sendPushCallSites();

  it("finds the call sites at all", () => {
    // Without this the suite below passes vacuously the moment the regex, the pathspec, or the
    // `sendPush` name drifts — reporting green while checking nothing.
    expect(sites.length, "no sendPush call sites found — the sweep is broken, not the code").toBeGreaterThan(5);
  });

  it("every call passes orgId", () => {
    const offenders = sites.filter((s) => !/\borgId\b/.test(s.options)).map((s) => `${s.file}:${s.line}`);

    expect(
      offenders,
      "sendPush without orgId falls back to getDefaultOrgId() — the FIRST org in the table — so " +
        "the notification is logged against the wrong camp and the recipient never sees it. " +
        "`orgId` is in scope at every existing call site (from requireOrgContext or the function's " +
        "own parameters); pass it.",
    ).toEqual([]);
  });
});
