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
 *
 * One cross-file case is recognized: a shared scope gate (RECOGNIZED_GATE_HELPERS) that a
 * whole surface's actions call instead of the primitives. A helper counts only where the
 * action file imports it from that helper's own module, and a self-test below proves each
 * helper itself reaches both requireAdminContext and hasAdminRole, so the list cannot
 * certify an ungated helper.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORTAL_ROOT = resolve(__dirname, "../..");
const SRC_ROOT = resolve(PORTAL_ROOT, "src");
const ADMIN_ROOT = resolve(SRC_ROOT, "app/admin");

// Only the real primitives — NOT local wrapper names like requireFinanceContext.
// Those wrappers are same-file functions the BFS below already walks into via
// CALL_RE; if they were also listed here, a wrapper whose own body never calls
// a real gate would still self-certify just because its name is a gate token.
// Requires an actual call (trailing `(`) so a mention in a comment or string
// doesn't count as reaching the gate.
const GATE_RE = /\b(requireAdminContext|requireFullAdminContext|hasAdminRole)\s*\(/;

/**
 * Shared scope gates (ADR-132 decision 6): helper name → its module, relative to apps/portal/src.
 * Each must reach requireAdminContext and hasAdminRole itself (asserted below).
 */
const RECOGNIZED_GATE_HELPERS: Record<string, string> = {
  requireShiftScope: "app/admin/shifts/shift-scope.ts",
  requireShiftOperator: "app/admin/shifts/shift-scope.ts",
  requireShiftReadScope: "app/admin/shifts/shift-scope.ts",
  requireOperationsScope: "lib/operations-event-scope.ts",
  requireFinancePaymentsScope: "lib/finance-payments-scope.ts",
  requireFinanceReconciliationScope: "lib/finance-payments-scope.ts",
  // Org-level finance gate (playa-0i3qp.11.69): no event scope, see context/decisions/067.
  requireFinanceOrgCaller: "lib/finance-payments-scope.ts",
};

const IMPORT_RE = /^import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"([^"]+)";/gm;

/** Where an import specifier resolves under apps/portal/src: relative or `@/` (tsconfig alias). */
function importTarget(spec: string, file: string): string | null {
  if (spec.startsWith("@/")) return spec.slice(2);
  if (!spec.startsWith(".")) return null;
  return relative(SRC_ROOT, resolve(dirname(file), spec)).replaceAll("\\", "/");
}

/** The recognized gate helpers `file` imports from their own module (relative or `@/` imports). */
function importedGateHelpers(source: string, file: string): string[] {
  const helpers: string[] = [];
  IMPORT_RE.lastIndex = 0;
  for (const match of source.matchAll(IMPORT_RE)) {
    const [, names, spec] = match;
    const target = importTarget(spec, file);
    if (target === null) continue;
    for (const raw of names.split(",")) {
      const name = raw.trim();
      // A renamed import (`a as b`) is not recognized: the guard reads call names.
      if (!name || name.includes(" ")) continue;
      if (RECOGNIZED_GATE_HELPERS[name] === `${target}.ts`) helpers.push(name);
    }
  }
  return helpers;
}

function gateRe(helpers: readonly string[]): RegExp {
  if (helpers.length === 0) return GATE_RE;
  return new RegExp(`\\b(requireAdminContext|requireFullAdminContext|hasAdminRole|${helpers.join("|")})\\s*\\(`);
}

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

/**
 * Same-file BFS: does `exportName` reach a gate token? `helpers` are recognized gate helpers the
 * file imports from their own module (see importedGateHelpers).
 */
function reachesGate(source: string, exportName: string, helpers: readonly string[] = []): boolean {
  const gate = gateRe(helpers);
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
    if (gate.test(body)) {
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
    const helpers = importedGateHelpers(source, file);
    for (const name of listExportedAsyncNames(source)) {
      const key = `${rel}::${name}`;
      if (ADMIN_ACTION_AUTH_ALLOWLIST[key]) continue;
      if (!reachesGate(source, name, helpers)) ungated.push(key);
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

  it("recognizes a gate helper only when imported from its own module", () => {
    const file = join(ADMIN_ROOT, "shifts/shift-crud-actions.ts");
    const src = `
import { requireShiftScope } from "./shift-scope";
export async function doThing() {
  await requireShiftScope("token");
}
`;
    const helpers = importedGateHelpers(src, file);
    expect(helpers).toEqual(["requireShiftScope"]);
    expect(reachesGate(src, "doThing", helpers)).toBe(true);
  });

  it("recognizes a gate helper imported from its own module by the @/ alias", () => {
    const file = join(ADMIN_ROOT, "shelters/actions.ts");
    const src = `
import { requireOperationsScope } from "@/lib/operations-event-scope";
export async function doThing() {
  await requireOperationsScope("token");
}
`;
    const helpers = importedGateHelpers(src, file);
    expect(helpers).toEqual(["requireOperationsScope"]);
    expect(reachesGate(src, "doThing", helpers)).toBe(true);
  });

  it("recognizes a gate helper imported from its own module by a relative path", () => {
    const file = join(ADMIN_ROOT, "shelters/actions.ts");
    const src = `
import { requireOperationsScope } from "../../../lib/operations-event-scope";
export async function doThing() {
  await requireOperationsScope("token");
}
`;
    expect(importedGateHelpers(src, file)).toEqual(["requireOperationsScope"]);
  });

  it("does not recognize a same-named helper from another module", () => {
    const file = join(ADMIN_ROOT, "shelters/actions.ts");
    for (const spec of ["./my-own-scope", "@/lib/my-own-scope", "@playa-os/portal-auth"]) {
      const src = `
import { requireOperationsScope } from "${spec}";
export async function doThing() {
  await requireOperationsScope("token");
}
`;
      const helpers = importedGateHelpers(src, file);
      expect(helpers, spec).toEqual([]);
      expect(reachesGate(src, "doThing", helpers), spec).toBe(false);
    }
  });

  it("does not recognize a renamed import", () => {
    const src = `
import { requireOperationsScope as gate } from "@/lib/operations-event-scope";
export async function doThing() {
  await gate("token");
}
`;
    expect(importedGateHelpers(src, join(ADMIN_ROOT, "shelters/actions.ts"))).toEqual([]);
  });

  it("does not recognize a same-named local helper that was never imported", () => {
    const src = `
async function requireOperationsScope() {
  return { orgId: "hardcoded" };
}
export async function doThing() {
  await requireOperationsScope();
}
`;
    expect(reachesGate(src, "doThing", importedGateHelpers(src, join(ADMIN_ROOT, "shelters/x-actions.ts")))).toBe(
      false,
    );
  });

  it("allowlist entries must include a non-empty rationale", () => {
    for (const [key, rationale] of Object.entries(ADMIN_ACTION_AUTH_ALLOWLIST)) {
      expect(rationale.trim().length, `empty rationale for ${key}`).toBeGreaterThan(0);
    }
  });
});

describe("recognized gate helpers are gated themselves", () => {
  for (const [helper, module] of Object.entries(RECOGNIZED_GATE_HELPERS)) {
    it(`${helper} (${module}) reaches requireAdminContext and hasAdminRole`, () => {
      const source = readFileSync(join(SRC_ROOT, module), "utf8");
      // Only the primitives count here: a helper may not certify itself through the list.
      const requiresAdmin = /\brequireAdminContext\s*\(/;
      const requiresRole = /\bhasAdminRole\s*\(/;
      expect(reachesPattern(source, helper, requiresAdmin), `${helper} must call requireAdminContext`).toBe(true);
      expect(reachesPattern(source, helper, requiresRole), `${helper} must call hasAdminRole`).toBe(true);
    });
  }
});

/** Same-file BFS against an arbitrary call pattern, for the helper self-test. */
function reachesPattern(source: string, name: string, pattern: RegExp): boolean {
  const bodies = splitFunctionBodies(source);
  const seen = new Set<string>();
  const queue = [name];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    if (seen.has(current)) continue;
    seen.add(current);
    const body = bodies.get(current);
    if (!body) continue;
    if (pattern.test(body)) return true;
    for (const match of body.matchAll(CALL_RE)) if (bodies.has(match[1])) queue.push(match[1]);
  }
  return false;
}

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
