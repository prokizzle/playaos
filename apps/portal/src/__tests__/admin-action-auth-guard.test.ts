import { describe, expect, it } from "vitest";

import { ADMIN_ACTION_AUTH_ALLOWLIST } from "./admin-action-auth-allowlist";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * PLA-1083 / ADR-077 Phase 5 — every `export async function` under
 * apps/portal/src/app/admin/ (files matching *actions*.ts) must transitively
 * reach an admin gate within the same file.
 *
 * Gate tokens (requireOrgContext alone does NOT pass — that was the Phase 1 hole):
 *   requireAdminContext | requireFullAdminContext | hasAdminRole
 *   | requireFinanceAdminContext | requireFinanceContext | requireFinanceAdmin
 *
 * Cross-file / package-boundary call graphs are out of scope for v1; admin wrappers
 * almost always call same-file siblings. Document intentional exceptions in
 * admin-action-auth-allowlist.ts.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORTAL_ROOT = resolve(__dirname, "../..");
const ADMIN_ROOT = resolve(PORTAL_ROOT, "src/app/admin");

// Only the real primitives — NOT local wrapper names like requireFinanceContext.
// Those wrappers are same-file functions the BFS below already walks into via
// CALL_RE; if they were also listed here, a wrapper whose own body never calls
// a real gate would still self-certify just because its name is a gate token.
// Requires an actual call (trailing `(`) so a mention in a comment or string
// doesn't count as reaching the gate.
const GATE_RE = /\b(requireAdminContext|requireFullAdminContext|hasAdminRole)\s*\(/;

// Type parameters (`function runWrite<T>(`) are optional, so generic helpers are walked too.
const EXPORT_ASYNC_RE = /^export async function (\w+)\s*(?:<[^(]*>)?\s*\(/gm;
const ANY_FN_RE = /^(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*(?:<[^(]*>)?\s*\(/gm;
const CALL_RE = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
// Backward-compat alias exports, e.g. `export const getMembers = getProfiles;`
const ALIAS_EXPORT_RE = /^export const (\w+) = (\w+);/gm;

function listActionFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listActionFiles(full));
      continue;
    }
    if (!entry.name.includes("actions")) continue;
    if (!entry.name.endsWith(".ts")) continue;
    if (entry.name.includes(".test.") || entry.name.includes("harness")) continue;
    out.push(full);
  }
  return out;
}

/** Map function name → body slice (start of declaration through next declaration). */
function splitFunctionBodies(source: string): Map<string, string> {
  const starts: { pos: number; name: string }[] = [];
  for (const re of [ANY_FN_RE, EXPORT_ASYNC_RE]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null = re.exec(source);
    while (m) {
      starts.push({ pos: m.index, name: m[1] });
      m = re.exec(source);
    }
  }
  starts.sort((a, b) => a.pos - b.pos);
  // Last declaration of a duplicated name wins (export async function after a
  // local helper of the same name is unusual; prefer the later body).
  const unique: { pos: number; name: string }[] = [];
  const seen = new Set<string>();
  for (let i = starts.length - 1; i >= 0; i -= 1) {
    const item = starts[i];
    if (seen.has(item.name)) continue;
    seen.add(item.name);
    unique.push(item);
  }
  unique.sort((a, b) => a.pos - b.pos);

  const bodies = new Map<string, string>();
  for (let i = 0; i < unique.length; i += 1) {
    const end = i + 1 < unique.length ? unique[i + 1].pos : source.length;
    bodies.set(unique[i].name, source.slice(unique[i].pos, end));
  }

  // Alias exports (`export const getMembers = getProfiles;`) aren't function
  // declarations, so they can't be position-sliced like the rest — give each
  // a synthetic one-line body that just calls its target, so the existing
  // CALL_RE/visit() traversal resolves it like any other same-file call.
  for (const [alias, target] of listExportAliases(source)) {
    if (!bodies.has(alias)) bodies.set(alias, `${target}();`);
  }

  return bodies;
}

function listExportAliases(source: string): [string, string][] {
  const aliases: [string, string][] = [];
  ALIAS_EXPORT_RE.lastIndex = 0;
  let m: RegExpExecArray | null = ALIAS_EXPORT_RE.exec(source);
  while (m) {
    aliases.push([m[1], m[2]]);
    m = ALIAS_EXPORT_RE.exec(source);
  }
  return aliases;
}

function listExportedAsyncNames(source: string): string[] {
  const names: string[] = [];
  EXPORT_ASYNC_RE.lastIndex = 0;
  let m: RegExpExecArray | null = EXPORT_ASYNC_RE.exec(source);
  while (m) {
    names.push(m[1]);
    m = EXPORT_ASYNC_RE.exec(source);
  }
  for (const [alias] of listExportAliases(source)) {
    names.push(alias);
  }
  return names;
}

/** Same-file BFS: does `exportName` reach a gate token? */
function reachesGate(source: string, exportName: string): boolean {
  const bodies = splitFunctionBodies(source);
  const memo = new Map<string, boolean>();

  function visit(name: string, stack: Set<string>): boolean {
    const cached = memo.get(name);
    if (cached !== undefined) return cached;
    if (stack.has(name)) return false;
    const body = bodies.get(name);
    if (!body) {
      memo.set(name, false);
      return false;
    }
    if (GATE_RE.test(body)) {
      memo.set(name, true);
      return true;
    }
    stack.add(name);
    // Collect all callees before recursing — visit() reuses this same shared,
    // stateful `g`-flag regex, so interleaving exec() calls with recursion
    // would corrupt the caller's lastIndex mid-iteration.
    const callees = [...body.matchAll(CALL_RE)].map((match) => match[1]);
    for (const callee of callees) {
      if (bodies.has(callee) && visit(callee, stack)) {
        memo.set(name, true);
        stack.delete(name);
        return true;
      }
    }
    stack.delete(name);
    memo.set(name, false);
    return false;
  }

  return visit(exportName, new Set());
}

function findUngatedExports(): string[] {
  if (!existsSync(ADMIN_ROOT)) {
    throw new Error(`admin root missing: ${ADMIN_ROOT}`);
  }
  const ungated: string[] = [];
  for (const file of listActionFiles(ADMIN_ROOT)) {
    const source = readFileSync(file, "utf8");
    const rel = relative(ADMIN_ROOT, file).replaceAll("\\", "/");
    for (const name of listExportedAsyncNames(source)) {
      const key = `${rel}::${name}`;
      if (ADMIN_ACTION_AUTH_ALLOWLIST[key]) continue;
      if (!reachesGate(source, name)) ungated.push(key);
    }
  }
  return ungated.sort();
}

describe("admin action auth guard fixtures (PLA-1083)", () => {
  it("passes when the export calls requireAdminContext directly", () => {
    const src = `
export async function doThing() {
  await requireAdminContext();
}
`;
    expect(reachesGate(src, "doThing")).toBe(true);
  });

  it("passes when a same-file helper wraps the gate", () => {
    const src = `
async function requireFinanceContext() {
  return requireAdminContext();
}
export async function doThing() {
  await requireFinanceContext();
}
`;
    expect(reachesGate(src, "doThing")).toBe(true);
  });

  it("fails when only requireOrgContext is used", () => {
    const src = `
export async function doThing() {
  await requireOrgContext();
}
`;
    expect(reachesGate(src, "doThing")).toBe(false);
  });

  it("rejects a gate token that only appears in a comment, not a call", () => {
    const src = `
export async function doThing() {
  // requireAdminContext is checked elsewhere
  await requireOrgContext();
}
`;
    expect(reachesGate(src, "doThing")).toBe(false);
  });

  it("finds a gate reached only through the last of several same-file calls", () => {
    // Regression: a shared, stateful CALL_RE reused across recursive visit()
    // calls corrupted the outer loop's position, causing calls after the
    // first recursion to be skipped entirely.
    const src = `
function helperA() {
  return "no gate here";
}
function helperB() {
  return "no gate here either";
}
function helperC() {
  return requireAdminContext();
}
export async function doThing() {
  helperA();
  helperB();
  helperC();
}
`;
    expect(reachesGate(src, "doThing")).toBe(true);
  });

  it("fails when a same-file finance wrapper never calls a real gate", () => {
    const src = `
async function requireFinanceContext() {
  return { orgId: "hardcoded" };
}
export async function doThing() {
  await requireFinanceContext();
}
`;
    expect(reachesGate(src, "doThing")).toBe(false);
  });

  it("resolves a backward-compat alias export to its aliased target", () => {
    const src = `
export async function doThing() {
  await requireAdminContext();
}
export const doThingAlias = doThing;
`;
    expect(listExportedAsyncNames(src)).toContain("doThingAlias");
    expect(reachesGate(src, "doThingAlias")).toBe(true);
  });

  it("fails an alias export whose target never reaches a gate", () => {
    const src = `
export async function doThing() {
  await requireOrgContext();
}
export const doThingAlias = doThing;
`;
    expect(reachesGate(src, "doThingAlias")).toBe(false);
  });

  it("allowlist entries must include a non-empty rationale", () => {
    for (const [key, rationale] of Object.entries(ADMIN_ACTION_AUTH_ALLOWLIST)) {
      expect(rationale.trim().length, `empty rationale for ${key}`).toBeGreaterThan(0);
    }
  });
});

describe("admin Server Actions reach an auth gate (PLA-1083)", () => {
  it("finds the admin tree", () => {
    expect(existsSync(ADMIN_ROOT)).toBe(true);
    expect(listActionFiles(ADMIN_ROOT).length).toBeGreaterThan(10);
  });

  it("has no ungated exports outside the allowlist", () => {
    const ungated = findUngatedExports();
    expect(ungated, ungated.join("\n")).toEqual([]);
  });

  it("allowlist keys refer to real exports (no stale entries)", () => {
    const existing = new Set<string>();
    for (const file of listActionFiles(ADMIN_ROOT)) {
      const source = readFileSync(file, "utf8");
      const rel = relative(ADMIN_ROOT, file).replaceAll("\\", "/");
      for (const name of listExportedAsyncNames(source)) {
        existing.add(`${rel}::${name}`);
      }
    }
    for (const key of Object.keys(ADMIN_ACTION_AUTH_ALLOWLIST)) {
      expect(existing.has(key), `stale allowlist key ${key}`).toBe(true);
    }
  });
});
