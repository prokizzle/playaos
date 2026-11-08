import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.33 — `lockOrCreateParticipation` (mirror.ts) writes an event's participation
 * without checking the event. Its callers own that check (ADR-132: archived events are read-only):
 * each must hold the event FOR SHARE and refuse an archived one before it calls the helper.
 *
 * This guard pins the caller set and the guard each one runs first. A new caller fails here until
 * it adds its own archived check and is listed below.
 */

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CALL = "lockOrCreateParticipation(";

/** `file:function` → the archived-event check that must run earlier in that function. */
const EXPECTED_CALLERS: Record<string, string> = {
  "participation/write.ts:writeEventScope": "assertEventWritable(",
  "participation/mirror.ts:mirrorYearToMainEvent": "isMainEventArchived(",
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

interface CallSite {
  key: string;
  /** Source of the enclosing function, up to the call. */
  before: string;
}

function callSites(): CallSite[] {
  return sourceFiles(SRC_ROOT).flatMap((path) => {
    const text = readFileSync(path, "utf8");
    const file = relative(SRC_ROOT, path);
    const sites: CallSite[] = [];
    for (let at = text.indexOf(CALL); at !== -1; at = text.indexOf(CALL, at + CALL.length)) {
      if (text.slice(Math.max(0, at - "function ".length), at) === "function ") continue;
      const head = text.slice(0, at);
      const matches = [...head.matchAll(/function\s+(\w+)\s*\(/g)];
      const last = matches.at(-1);
      sites.push({
        key: `${file}:${last?.[1] ?? "<top level>"}`,
        before: last?.index === undefined ? head : head.slice(last.index),
      });
    }
    return sites;
  });
}

describe("lockOrCreateParticipation callers (playa-0i3qp.11.2.33)", () => {
  const sites = callSites();

  it("is called only from the reviewed writers", () => {
    expect(sites.map((site) => site.key).sort()).toEqual(Object.keys(EXPECTED_CALLERS).sort());
  });

  it("runs each caller's archived-event check before the call", () => {
    for (const site of sites) {
      const guard = EXPECTED_CALLERS[site.key];
      expect(guard, site.key).toBeDefined();
      expect(site.before, `${site.key} must call ${guard} first`).toContain(guard);
    }
  });
});
