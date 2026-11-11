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
 * Second guard (playa-0i3qp.11.2.32): archived events are read-only, so resolveRenderedEventScope
 * and resolveRenderedAdminEvent refuse an archived event unless the caller passes `access: "read"`.
 * A Server Action that opts into read access must be listed in READ_ACCESS_ALLOWED with the reason
 * it never writes the scope, or an archived event's data could be mutated behind a "read" label.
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
  {
    file: "apps/portal/src/app/admin/settings/teams/actions.ts",
    callee: "resolveRenderedEventScope",
    reason: "admin teams grant admin privilege; only full admins manage them, matching the page",
  },
];

/** Resolvers that take an `access` option, and the index of their options argument. */
const ACCESS_RESOLVERS: Readonly<Record<string, number>> = {
  resolveRenderedEventScope: 3,
  resolveRenderedAdminEvent: 3,
};
/**
 * The whole portal source tree: "use server" files also live outside app/ (server/, components/,
 * lib/content/), and server-only helpers in lib/ run inside the actions that call them.
 */
const ACCESS_SCAN_ROOT = "apps/portal/src";

interface ReadAllowEntry extends AllowEntry {
  /** The named function that makes the call, so each allowed action carries its own reason. */
  readonly action: string;
}

const CALENDAR_ACTIONS = "apps/portal/src/app/admin/calendar/actions.ts";
const VENDOR_ACTIONS = "apps/portal/src/app/admin/vendors/actions.ts";
const RENDERED_SCOPE = "resolveRenderedEventScope";

/**
 * Server Actions allowed to resolve the rendered scope with `access: "read"` (or an access value the
 * scanner cannot prove is "write"), so they still run on an archived event. Archived refuses config
 * and operational writes; it allows reads, writes outside the portal, and reconciliation (money
 * recorded after the fact). Add an entry only with the reason the action is one of those.
 */
const READ_ACCESS_ALLOWED: readonly ReadAllowEntry[] = [
  {
    file: "apps/portal/src/app/admin/applications/query-actions.ts",
    callee: RENDERED_SCOPE,
    action: "renderedApplicationScope",
    reason:
      "re-authorizes the page's scope token for checkCapacity and getApplications, which count and list applications and write nothing; application writes (transition, approve, schedule) re-authorize with write access (playa-0i3qp.11.5.8)",
  },
  {
    file: "apps/portal/src/app/admin/kitchen/briefing/actions.ts",
    callee: RENDERED_SCOPE,
    action: "generateBriefingAction",
    reason: "reads the scope's menu and headcount and returns AI text, writes nothing (playa-0i3qp.11.17)",
  },
  {
    file: "apps/portal/src/app/admin/scholarships/actions.ts",
    callee: RENDERED_SCOPE,
    action: "getScholarshipStats",
    reason: "counts the scope's scholarships and returns totals, writes nothing (playa-0i3qp.11.2.19)",
  },
  {
    file: "apps/portal/src/app/admin/members/actions.ts",
    callee: RENDERED_SCOPE,
    action: "getProfileById",
    reason:
      "the admin member detail's read: loads the profile and the scope's participation, writes nothing (updateProfileFull re-authorizes with write access)",
  },
  {
    file: "apps/portal/src/app/admin/shifts/shift-scope.ts",
    callee: RENDERED_SCOPE,
    action: "requireShiftReadScope",
    reason:
      "the planner's lookup entry: only shift-query-actions.ts calls it, and those exports never write (pinned in shift-scope.test.ts)",
  },
  {
    file: "apps/portal/src/lib/finance-payments-scope.ts",
    callee: RENDERED_SCOPE,
    action: "requireFinanceReconciliationScope",
    reason:
      "reconciliation: only recordManualPayment and recordRefund call it, to record money after an event ends (pinned in finance-payments-scope.test.ts)",
  },
  {
    file: CALENDAR_ACTIONS,
    callee: RENDERED_SCOPE,
    action: "syncBirthdays",
    reason: "reads portal rows; writes only to external Google Calendar",
  },
  {
    file: CALENDAR_ACTIONS,
    callee: RENDERED_SCOPE,
    action: "syncTravelDates",
    reason: "reads portal rows; writes only to external Google Calendar",
  },
  {
    file: "apps/portal/src/app/admin/members/[id]/member-add-ons-actions.ts",
    callee: RENDERED_SCOPE,
    action: "setMemberAddOnAttestation",
    reason: "reconciliation: records add-on purchase/refund",
  },
  {
    file: VENDOR_ACTIONS,
    callee: RENDERED_SCOPE,
    action: "createPayment",
    reason: "reconciliation: vendor invoices routinely arrive after the event ends",
  },
  {
    file: VENDOR_ACTIONS,
    callee: RENDERED_SCOPE,
    action: "updatePayment",
    reason: "reconciliation: corrects a recorded vendor payment after the event ends",
  },
  {
    file: VENDOR_ACTIONS,
    callee: RENDERED_SCOPE,
    action: "updatePaymentStatus",
    reason: "reconciliation: marks a vendor payment paid or cancelled after the event ends",
  },
  {
    file: "apps/portal/src/app/admin/logistics/unsure-dates/actions.ts",
    callee: RENDERED_SCOPE,
    action: "getUnsureDateMembers",
    reason: "read-only: lists members missing a travel date; never writes",
  },
  {
    file: "apps/portal/src/app/admin/bikes/actions.ts",
    callee: RENDERED_SCOPE,
    action: "returnBike",
    reason: "reconciliation: bike returns and deposit refunds happen after the event ends",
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
    const isAdmin = isNode(value) && value.type === "Literal" && value.value === "admin";
    // A computed key (`{ [k]: "admin" }`) may name `role`, so an "admin" value under one counts.
    if (prop.computed === true) return isAdmin;
    const keyName = isNode(key) ? (key.name ?? key.value) : undefined;
    return keyName === "role" && isAdmin;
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

/** "write" when the call cannot open read access, "read" for a literal read, "dynamic" when unprovable. */
type AccessKind = "write" | "read" | "dynamic";

interface ReadAccessCall {
  readonly file: string;
  readonly callee: string;
  /** The innermost named function around the call, or "" at module level. */
  readonly action: string;
  readonly line: number;
  readonly access: Exclude<AccessKind, "write">;
}

const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

/** True when `statements` opens with a "use server" directive prologue entry. */
function hasUseServerDirective(statements: unknown): boolean {
  if (!Array.isArray(statements)) return false;
  for (const statement of statements) {
    if (!isNode(statement) || statement.type !== "ExpressionStatement") return false;
    const expression = statement.expression;
    if (!isNode(expression) || expression.type !== "Literal" || typeof expression.value !== "string") return false;
    if (statement.directive === "use server" || expression.value === "use server") return true;
  }
  return false;
}

function isInlineServerFunction(node: AstNode): boolean {
  if (!FUNCTION_TYPES.has(node.type)) return false;
  const body = node.body;
  if (!isNode(body) || (body.type !== "BlockStatement" && body.type !== "FunctionBody")) return false;
  return hasUseServerDirective(body.body);
}

/** Like walk, but tells the visitor whether the node sits in a "use server" file or function. */
function walkServer(node: AstNode, inServer: boolean, visit: (node: AstNode, inServer: boolean) => void): void {
  const here = inServer || isInlineServerFunction(node);
  visit(node, here);
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (isNode(child)) walkServer(child, here, visit);
    }
  }
}

/**
 * Only an inline object literal is proven. An options identifier is dynamic even when it is bound to
 * a const: `opts.access = "read"` mutates a const object, so its initializer proves nothing.
 */
function accessOfOptions(node: AstNode | undefined): AccessKind {
  if (!node) return "write";
  if (node.type !== "ObjectExpression") return "dynamic";
  const properties = ((node.properties as unknown[]) ?? []).filter(isNode);
  // A computed key (`{ [key]: "read" }`, `{ [access]: "read" }`) may name `access`: unprovable.
  if (properties.some((prop) => prop.type === "Property" && prop.computed === true)) return "dynamic";
  // The last duplicate key wins in JavaScript, so `{ access: "write", access: "read" }` is a read.
  const access = properties
    .filter((prop) => {
      const key = prop.key;
      return prop.type === "Property" && isNode(key) && (key.name ?? key.value) === "access";
    })
    .at(-1);
  if (!access) return properties.some((prop) => prop.type === "SpreadElement") ? "dynamic" : "write";
  // A spread after `access` can override it, so the literal no longer decides the value.
  if (properties.slice(properties.indexOf(access) + 1).some((prop) => prop.type === "SpreadElement")) return "dynamic";
  const value = access.value;
  if (!isNode(value) || value.type !== "Literal") return "dynamic";
  if (value.value === "write") return "write";
  return value.value === "read" ? "read" : "dynamic";
}

/** Local names bound to a resolver, so `import { resolveRenderedEventScope as scope }` is still seen. */
function collectResolverAliases(program: AstNode): Map<string, string> {
  const aliases = new Map<string, string>();
  walk(program, (node) => {
    if (node.type !== "ImportSpecifier" || !isNode(node.imported) || !isNode(node.local)) return;
    const imported = (node.imported.name ?? node.imported.value) as string;
    if (imported in ACCESS_RESOLVERS) aliases.set(node.local.name as string, imported);
  });
  return aliases;
}

/** The resolver a call targets: a bare or aliased identifier, or a namespace member (`ns.resolve…`). */
function resolverCallee(node: AstNode, aliases: Map<string, string>): string | undefined {
  const callee = node.callee;
  if (!isNode(callee)) return undefined;
  if (callee.type === "Identifier") {
    const name = callee.name as string;
    return aliases.get(name) ?? (name in ACCESS_RESOLVERS ? name : undefined);
  }
  if (callee.type !== "MemberExpression" || !isNode(callee.property)) return undefined;
  const property = callee.property.name as string;
  return property in ACCESS_RESOLVERS ? property : undefined;
}

interface NamedRange {
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

/** Spans of named functions: declarations, and functions bound to a variable. */
function collectFunctionRanges(program: AstNode): NamedRange[] {
  const ranges: NamedRange[] = [];
  walk(program, (node) => {
    const fn =
      node.type === "VariableDeclarator" && isNode(node.init) && FUNCTION_TYPES.has(node.init.type) ? node : undefined;
    const named = node.type === "FunctionDeclaration" ? node : fn;
    if (!named || !isNode(named.id) || named.id.type !== "Identifier") return;
    if (typeof named.start !== "number" || typeof named.end !== "number") return;
    ranges.push({ name: named.id.name as string, start: named.start, end: named.end });
  });
  return ranges;
}

function enclosingName(ranges: readonly NamedRange[], offset: unknown): string {
  if (typeof offset !== "number") return "";
  const around = ranges.filter((range) => range.start <= offset && offset < range.end);
  around.sort((a, b) => b.start - a.start);
  return around[0]?.name ?? "";
}

/** True for a module that imports "server-only": its helpers run inside the Server Actions calling them. */
function importsServerOnly(program: AstNode): boolean {
  return ((program.body as unknown[]) ?? [])
    .filter(isNode)
    .some((node) => node.type === "ImportDeclaration" && isNode(node.source) && node.source.value === "server-only");
}

/** Resolver calls in Server Action code that may open read access to the rendered scope. */
function scanReadAccess(file: string, text: string): ReadAccessCall[] {
  const program = parseAst(text, { lang: file.endsWith(".tsx") ? "tsx" : "ts" } as Parameters<
    typeof parseAst
  >[1]) as unknown as AstNode;

  const aliases = collectResolverAliases(program);
  const serverModule = hasUseServerDirective(program.body) || importsServerOnly(program);
  const ranges = collectFunctionRanges(program);

  const found: ReadAccessCall[] = [];
  walkServer(program, serverModule, (node, inServer) => {
    if (!inServer || node.type !== "CallExpression") return;
    const callee = resolverCallee(node, aliases) ?? "";
    const optionsIndex = ACCESS_RESOLVERS[callee];
    if (optionsIndex === undefined) return;
    const access = accessOfOptions(args(node)[optionsIndex]);
    if (access === "write") return;
    found.push({ file, callee, action: enclosingName(ranges, node.start), line: lineAt(text, node.start), access });
  });
  return found;
}

const READ_ACCESS_CALLS = sourceFiles(ACCESS_SCAN_ROOT).flatMap((file) =>
  scanReadAccess(toRepoPath(file), readFileSync(join(ROOT, file), "utf8")),
);
const isAllowedBy =
  (entry: ReadAllowEntry) =>
  (call: ReadAccessCall): boolean =>
    entry.file === call.file && entry.callee === call.callee && entry.action === call.action;
const isReadAccessAllowed = (call: ReadAccessCall): boolean =>
  READ_ACCESS_ALLOWED.some((entry) => isAllowedBy(entry)(call));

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

  it("classifies an admin value under a computed key as elevated", () => {
    const program = parseAst('f({ ...ctx, [key]: "admin" });', { lang: "ts" } as Parameters<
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

describe("rendered-scope read access is allowlisted (playa-0i3qp.11.2.32)", () => {
  it("lists every Server Action resolver call that opens read access", () => {
    const offenders = READ_ACCESS_CALLS.filter((call) => !isReadAccessAllowed(call)).map(
      (call) => `${call.file}:${call.line} ${call.action} ${call.callee}(access ${call.access})`,
    );
    expect(offenders).toEqual([]);
  });

  it("keeps every READ_ACCESS_ALLOWED entry matched to a live call, so the allowlist cannot go stale", () => {
    const stale = READ_ACCESS_ALLOWED.filter((entry) => !READ_ACCESS_CALLS.some(isAllowedBy(entry))).map(
      (entry) => `${entry.file} ${entry.action} ${entry.callee}`,
    );
    expect(stale).toEqual([]);
  });

  it("gives every READ_ACCESS_ALLOWED entry a reason", () => {
    expect(READ_ACCESS_ALLOWED.filter((entry) => entry.reason.trim().length === 0)).toEqual([]);
  });

  describe("detector self-test", () => {
    const detect = (source: string) => scanReadAccess("fixture.ts", source).map((call) => call.access);

    it("flags a literal read in a use-server file, for both resolvers", () => {
      expect(
        detect(`"use server";
          export async function a() { await resolveRenderedEventScope(actor, token, "manage", { access: "read" }); }
          export async function b() { await resolveRenderedAdminEvent(actor, id, "manage", { access: "read" }); }`),
      ).toEqual(["read", "read"]);
    });

    it("flags a read inside an inline use-server action in a non-server file", () => {
      expect(
        detect(`export default async function Page() {
          async function save() {
            "use server";
            await resolveRenderedEventScope(actor, token, "manage", { allowEvent, access: "read" });
          }
          return save;
        }`),
      ).toEqual(["read"]);
    });

    it("treats an options identifier as dynamic, even a const bound to write", () => {
      expect(
        detect(`"use server";
          const readOpts = { access: "read" };
          const writeOpts = { access: "write" };
          export async function a() { await resolveRenderedEventScope(actor, token, "manage", readOpts); }
          export async function b() { await resolveRenderedEventScope(actor, token, "manage", writeOpts); }`),
      ).toEqual(["dynamic", "dynamic"]);
    });

    it("does not trust a const options object, whose access can be mutated", () => {
      expect(
        detect(`"use server";
          const opts = { access: "write" };
          opts.access = "read";
          export async function a() { await resolveRenderedEventScope(actor, token, "manage", opts); }`),
      ).toEqual(["dynamic"]);
    });

    it("flags an access value it cannot prove is write as dynamic", () => {
      expect(
        detect(`"use server";
          export async function a(mode) { await resolveRenderedEventScope(actor, token, "manage", { access: mode }); }
          export async function b(opts) { await resolveRenderedAdminEvent(actor, id, "manage", opts); }
          export async function c(rest) { await resolveRenderedEventScope(actor, token, "manage", { ...rest }); }`),
      ).toEqual(["dynamic", "dynamic", "dynamic"]);
    });

    it("names the action that makes the call", () => {
      expect(
        scanReadAccess(
          "fixture.ts",
          `"use server";
          export async function createPayment() { await resolveRenderedEventScope(actor, token, "manage", { access: "read" }); }
          export const sync = async () => { await resolveRenderedEventScope(actor, token, "manage", { access: "read" }); };`,
        ).map((call) => call.action),
      ).toEqual(["createPayment", "sync"]);
    });

    it("treats a spread after access as dynamic", () => {
      expect(
        detect(`"use server";
          export async function a(rest) { await resolveRenderedEventScope(actor, token, "manage", { access: "write", ...rest }); }`),
      ).toEqual(["dynamic"]);
    });

    it("treats any computed key as dynamic, wherever it sits", () => {
      expect(
        detect(`"use server";
          export async function a() { await resolveRenderedEventScope(actor, token, "manage", { [key]: "read" }); }
          export async function b() { await resolveRenderedEventScope(actor, token, "manage", { access: "write", [key]: "read" }); }
          export async function c() { await resolveRenderedEventScope(actor, token, "manage", { [key]: "read", access: "write" }); }
          export async function d() { await resolveRenderedEventScope(actor, token, "manage", { [access]: "read" }); }
          export async function e() { await resolveRenderedEventScope(actor, token, "manage", { ["access"]: "read" }); }`),
      ).toEqual(["dynamic", "dynamic", "dynamic", "dynamic", "dynamic"]);
    });

    it("reads the last of duplicate access keys, as JavaScript does", () => {
      expect(
        detect(`"use server";
          export async function a() { await resolveRenderedEventScope(actor, token, "manage", { access: "write", access: "read" }); }
          export async function b() { await resolveRenderedEventScope(actor, token, "manage", { access: "read", access: "write" }); }`),
      ).toEqual(["read"]);
    });

    it("sees aliased and namespace resolver calls", () => {
      expect(
        detect(`"use server";
          import { resolveRenderedEventScope as scope } from "@/lib/request-event-scope";
          import * as ctx from "@/lib/request-event-context";
          export async function a() { await scope(actor, token, "manage", { access: "read" }); }
          export async function b() { await ctx.resolveRenderedAdminEvent(actor, id, "manage", { access: "read" }); }`),
      ).toEqual(["read", "read"]);
    });

    it("does not trust a let options object, which can be reassigned", () => {
      expect(
        detect(`"use server";
          let opts = { access: "write" };
          opts = { access: "read" };
          export async function a() { await resolveRenderedEventScope(actor, token, "manage", opts); }`),
      ).toEqual(["dynamic"]);
    });

    it("scans server-only helper modules that actions call", () => {
      expect(
        detect(`import "server-only";
          export async function helper() { await resolveRenderedEventScope(actor, token, "manage", { access: "read" }); }`),
      ).toEqual(["read"]);
    });

    it("ignores default and explicit write access", () => {
      expect(
        detect(`"use server";
          export async function a() { await resolveRenderedEventScope(actor, token, "manage"); }
          export async function b() { await resolveRenderedEventScope(actor, token, "manage", { allowEvent }); }
          export async function c() { await resolveRenderedAdminEvent(actor, id, "manage", { access: "write" }); }`),
      ).toEqual([]);
    });

    it("ignores read access outside Server Action code", () => {
      expect(
        detect(`export async function load() {
          await resolveRenderedEventScope(actor, token, "manage", { access: "read" });
        }`),
      ).toEqual([]);
    });
  });
});
