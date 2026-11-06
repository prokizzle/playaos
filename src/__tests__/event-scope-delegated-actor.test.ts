import { describe, expect, it } from "vitest";
import { parseAst } from "vitest/node";

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

/**
 * Guard for playa-0i3qp.11.2.27: an admin surface that admits delegated admins (role "member" with
 * `adminRoles`) must not hand the event-scope resolver the caller's raw actor for "manage"-level
 * access. `assertEventAccess` admits only admin roles for "manage", so a delegate who passed the
 * surface's own gate would be denied the scope. The actor must come from `delegatedScopeActor`
 * (or its `financeScopeActor` wrapper) fed the surface's own gate result.
 *
 * Surfaces that are deliberately full-admin only keep the raw actor and are listed in
 * FULL_ADMIN_ONLY with the reason. Hard-coding `role: "admin"` in the actor is refused outright:
 * it elevates without naming the gate that justifies it.
 *
 * Parses with oxc via `vitest/node`'s `parseAst` (TypeScript 7 ships no JS parser API).
 */

const ROOT = join(__dirname, "../..");
const SCAN_ROOT = "apps/portal/src/app/admin";

/** Scope resolvers and the index of their `operation` argument; null = always "manage". */
const RESOLVERS: Readonly<Record<string, number | null>> = {
  getRequestEventScope: 1,
  readRequestEventSelection: 1,
  getRequestEventContext: 1,
  resolveRenderedEventScope: 2,
  resolveRenderedEvent: 2,
  resolveRenderedAdminEvent: 2,
  resolveEventContextSelection: 2,
  writeRenderedScopeFields: null,
};
const ELEVATED_OPERATIONS = new Set(["manage", "read_roster"]);
const ACTOR_HELPERS = new Set(["delegatedScopeActor", "financeScopeActor"]);
/** Calls that prove the caller passed a gate, so `delegatedScopeActor(actor, true)` is justified. */
const GATES = new Set(["hasAdminRole", "requireAdminContext", "requireFinanceContext", "requireFinanceAdminContext"]);

interface AllowEntry {
  readonly file: string;
  readonly callee: string;
  readonly reason: string;
}

/** Deliberately full-admin only: delegates are meant to be denied the manage scope here. */
const FULL_ADMIN_ONLY: readonly AllowEntry[] = [
  {
    file: "apps/portal/src/app/admin/events/[eventId]/requirements/page.tsx",
    callee: "resolveEventContextSelection",
    reason: "only admins who may manage the event edit its preparation checklist",
  },
  {
    file: "apps/portal/src/app/admin/events/[eventId]/requirements/actions.ts",
    callee: "resolveRenderedAdminEvent",
    reason: "requirement edits are organizer-only, like the page",
  },
  {
    file: "apps/portal/src/app/admin/events/actions.ts",
    callee: "resolveRenderedAdminEvent",
    reason: "participation decisions and event edits are reserved to admins who manage events",
  },
  {
    file: "apps/portal/src/app/admin/layout.tsx",
    callee: "getRequestEventContext",
    reason: "adminEventOperation(role) already downgrades delegates to read_description for the shell",
  },
  {
    file: "apps/portal/src/app/admin/events/page.tsx",
    callee: "getRequestEventContext",
    reason: "finance delegates get read_description on purpose; only full admins manage",
  },
];

interface AstNode {
  readonly type: string;
  readonly [key: string]: unknown;
}

const isNode = (value: unknown): value is AstNode =>
  typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";

function walk(node: AstNode, visit: (node: AstNode) => void): void {
  visit(node);
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isNode(child)) walk(child, visit);
    }
  }
}

const calleeName = (node: AstNode): string | undefined => {
  const callee = node.callee;
  return isNode(callee) && callee.type === "Identifier" ? (callee.name as string) : undefined;
};

const args = (node: AstNode): AstNode[] => ((node.arguments as unknown[]) ?? []).filter(isNode);

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

type ActorKind = "helper" | "hardcoded-admin" | "raw";

interface ResolverCall {
  readonly file: string;
  readonly callee: string;
  readonly line: number;
  readonly operation: string;
  readonly actor: ActorKind;
}

interface FileScan {
  readonly calls: ResolverCall[];
  readonly bareTrueHelperLines: number[];
  readonly hasGate: boolean;
}

const lineAt = (text: string, offset: unknown): number =>
  typeof offset === "number" ? text.slice(0, offset).split("\n").length : 0;

function isHelperCall(node: AstNode | undefined): boolean {
  return node?.type === "CallExpression" && ACTOR_HELPERS.has(calleeName(node) ?? "");
}

function hardcodesAdmin(node: AstNode): boolean {
  if (node.type !== "ObjectExpression") return false;
  return ((node.properties as unknown[]) ?? []).filter(isNode).some((prop) => {
    const key = prop.key;
    const value = prop.value;
    const keyName = isNode(key) ? (key.name ?? key.value) : undefined;
    return keyName === "role" && isNode(value) && value.type === "Literal" && value.value === "admin";
  });
}

function classifyActor(node: AstNode | undefined, constInits: Map<string, AstNode>): ActorKind {
  if (!node) return "raw";
  if (isHelperCall(node)) return "helper";
  if (node.type === "Identifier") return isHelperCall(constInits.get(node.name as string)) ? "helper" : "raw";
  return hardcodesAdmin(node) ? "hardcoded-admin" : "raw";
}

function operationOf(call: AstNode, index: number | null): string {
  if (index === null) return "manage";
  const arg = args(call)[index];
  return arg?.type === "Literal" && typeof arg.value === "string" ? arg.value : "dynamic";
}

function scanFile(file: string): FileScan {
  const text = readFileSync(join(ROOT, file), "utf8");
  const program = parseAst(text, { lang: file.endsWith(".tsx") ? "tsx" : "ts" } as Parameters<
    typeof parseAst
  >[1]) as unknown as AstNode;

  const constInits = new Map<string, AstNode>();
  const calls: ResolverCall[] = [];
  const bareTrueHelperLines: number[] = [];
  let hasGate = false;

  walk(program, (node) => {
    if (node.type === "VariableDeclarator" && isNode(node.id) && node.id.type === "Identifier" && isNode(node.init)) {
      constInits.set(node.id.name as string, node.init);
    }
  });
  walk(program, (node) => {
    if (node.type !== "CallExpression") return;
    const name = calleeName(node) ?? "";
    if (GATES.has(name)) hasGate = true;
    if (ACTOR_HELPERS.has(name)) {
      const verified = args(node)[1];
      if (verified?.type === "Literal" && verified.value === true) bareTrueHelperLines.push(lineAt(text, node.start));
    }
    if (!(name in RESOLVERS)) return;
    const operation = operationOf(node, RESOLVERS[name] ?? null);
    if (operation !== "dynamic" && !ELEVATED_OPERATIONS.has(operation)) return;
    calls.push({
      file,
      callee: name,
      line: lineAt(text, node.start),
      operation,
      actor: classifyActor(args(node)[0], constInits),
    });
  });
  return { calls, bareTrueHelperLines, hasGate };
}

const toRepoPath = (path: string): string => relative(ROOT, join(ROOT, path)).split(sep).join("/");
const SCANS = new Map(sourceFiles(SCAN_ROOT).map((file) => [toRepoPath(file), scanFile(file)]));
const ALL_CALLS = [...SCANS.values()].flatMap((scan) => scan.calls);
const isAllowed = (call: ResolverCall): boolean =>
  FULL_ADMIN_ONLY.some((entry) => entry.file === call.file && entry.callee === call.callee);
const describeCall = (call: ResolverCall): string =>
  `${call.file}:${call.line} ${call.callee}(${call.actor} actor, ${call.operation})`;

describe("event scope honors delegated admin roles (playa-0i3qp.11.2.27)", () => {
  it("finds the admin scope resolver calls it guards", () => {
    expect(ALL_CALLS.length).toBeGreaterThan(10);
  });

  it("passes every manage-level scope call an actor from delegatedScopeActor", () => {
    const offenders = ALL_CALLS.filter((call) => call.actor !== "helper" && !isAllowed(call)).map(describeCall);
    expect(offenders).toEqual([]);
  });

  it("keeps FULL_ADMIN_ONLY surfaces on the caller's raw actor, never an elevated one", () => {
    // An allowlisted surface is full-admin only, so a helper or hard-coded admin actor there would
    // elevate delegates the allowlist exists to deny. Drop the entry if the surface now admits them.
    const elevated = ALL_CALLS.filter((call) => isAllowed(call) && call.actor !== "raw").map(describeCall);
    expect(elevated).toEqual([]);
  });

  it("classifies a hard-coded admin actor as elevated, not raw", () => {
    const program = parseAst('f({ ...ctx, role: "admin" });', { lang: "ts" } as Parameters<
      typeof parseAst
    >[1]) as unknown as AstNode;
    let actor: ActorKind | undefined;
    walk(program, (node) => {
      if (node.type === "CallExpression") actor = classifyActor(args(node)[0], new Map());
    });
    expect(actor).toBe("hardcoded-admin");
  });

  it("names the gate before a delegatedScopeActor(actor, true)", () => {
    const ungated = [...SCANS.entries()]
      .filter(([, scan]) => scan.bareTrueHelperLines.length > 0 && !scan.hasGate)
      .map(([file, scan]) => `${file}:${scan.bareTrueHelperLines.join(",")}`);
    expect(ungated).toEqual([]);
  });

  it("keeps every FULL_ADMIN_ONLY entry matched to a live call, so the allowlist cannot go stale", () => {
    const stale = FULL_ADMIN_ONLY.filter(
      (entry) => !ALL_CALLS.some((call) => call.file === entry.file && call.callee === entry.callee),
    ).map((entry) => `${entry.file} ${entry.callee}`);
    expect(stale).toEqual([]);
  });
});
