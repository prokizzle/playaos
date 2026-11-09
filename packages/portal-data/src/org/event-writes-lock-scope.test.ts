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
  const transition = body("async function transitionOrgEvent(", "\nfunction scope(");
  const lock = body("async function lockOrgEvent(", "\nfunction parseConfiguration(");

  it("touches no table but events", () => {
    expect([...tablesTouched(transition), ...tablesTouched(lock)].every((table) => table === "events")).toBe(true);
    expect(tablesTouched(lock)).toEqual(["events"]);
  });

  it("takes its only row lock through lockOrgEvent", () => {
    expect(transition).not.toMatch(/\.for\(/);
    expect(transition).toContain("lockOrgEvent(tx");
    expect(lock.match(/\.for\("update"\)/g)).toHaveLength(1);
  });

  it("calls no helper that could lock another table", () => {
    const calls = [...transition.matchAll(/await\s+(\w+)\(/g)].map((match) => match[1]);
    expect(calls.every((name) => name === "lockOrgEvent" || name === "withWriteErrors")).toBe(true);
  });
});
