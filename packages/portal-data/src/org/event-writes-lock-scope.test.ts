import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.33 — the archived-event guards are deadlock-free only because archiving locks the
 * event row and nothing else: every writer locks its own row first, then the event FOR SHARE, so the
 * event row is the only lock both sides take. This pins the archive path to that one table.
 */

const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "event-writes.ts"), "utf8");

function body(start: string, end: string): string {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  expect(from, `${start} not found`).toBeGreaterThan(-1);
  expect(to, `${end} not found after ${start}`).toBeGreaterThan(from);
  return source.slice(from, to);
}

/** The tables each query builder call in `text` names: `.from(x)`, `.update(x)`, `.insert(x)`, `.delete(x)`. */
function tablesTouched(text: string): string[] {
  return [...text.matchAll(/\.(?:from|update|insert|delete)\(\s*(\w+)/g)].map((match) => match[1] ?? "");
}

describe("archiving locks only the event row (playa-0i3qp.11.2.33)", () => {
  // The one-row path. A lifecycle-owned camp-year target goes through the lifecycle's org-first
  // order instead (`transitionLifecycleYearEvent`, playa-0i3qp.11.5.6); nothing else leaves it.
  const transition = body("async function transitionOrgEvent(", "\n/** One rerun after");
  const unlessTarget = body("async function transitionUnlessLifecycleTarget(", "\nconst staleTarget");
  const oneRow = body("async function transitionOneRow(", "\n/**\n * The camp year whose");
  const targetRead = body("async function lifecycleTargetYear(", "\nfunction scope(");
  const lock = body("async function lockOrgEvent(", "\nfunction parseConfiguration(");

  it("touches no table but events, apart from an unlocked read of the camp-year mapping", () => {
    expect([...tablesTouched(oneRow), ...tablesTouched(lock)].every((table) => table === "events")).toBe(true);
    expect(tablesTouched(lock)).toEqual(["events"]);
    expect(tablesTouched(targetRead)).toEqual(["eventMigrationMappings"]);
    expect(tablesTouched(transition)).toEqual([]);
    expect(tablesTouched(unlessTarget)).toEqual([]);
  });

  it("takes its only row lock through lockOrgEvent", () => {
    for (const text of [transition, unlessTarget, oneRow, targetRead]) expect(text).not.toMatch(/\.for\(/);
    expect(oneRow).toContain("lockOrgEvent(tx");
    expect(lock.match(/\.for\("update"\)/g)).toHaveLength(1);
  });

  it("calls no helper that could lock another table on the one-row path", () => {
    const calls = (text: string) => [...text.matchAll(/await\s+(\w+)\(/g)].map((match) => match[1]);
    expect(calls(oneRow).every((name) => name === "lockOrgEvent")).toBe(true);
    expect(calls(unlessTarget).every((name) => name === "transitionOneRow" || name === "lifecycleTargetYear")).toBe(
      true,
    );
    expect(
      calls(transition).every((name) =>
        [
          "withWriteErrors",
          "lifecycleTargetYear",
          "transitionUnlessLifecycleTarget",
          "transitionLifecycleYearEvent",
        ].includes(name ?? ""),
      ),
    ).toBe(true);
  });
});
