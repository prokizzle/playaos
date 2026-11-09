import { describe, expect, it } from "vitest";
import { parseAst } from "vitest/node";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Guard for playa-0i3qp.11.25: a form bound to an event scope token must remount when the scope
 * changes. A soft navigation that changes the selected event re-renders the page with a new token,
 * but React reconciles the tree in place, so an uncontrolled draft typed for event A submits into
 * event B through B's freshly bound action (#2296, #2303, #2301).
 *
 * The fix is the scope-keyed form boundary: `key={token}` on the element, or on an ancestor element,
 * that receives anything carrying the token. A value carries the token when it is
 * `eventScopeToken(...)`, a const holding it, an action bound to it (`.bind(null, token)`), or an
 * object, array or closure built from one of those. Data loaded with the token does not carry it.
 *
 * A JSX element that takes a token-carrying prop outside such a boundary fails this guard unless it
 * is listed in UNKEYED_ALLOWED with the reason it holds no draft.
 *
 * Parses with oxc via `vitest/node`'s `parseAst`, like event-scope-delegated-actor.test.ts.
 */

const ROOT = join(__dirname, "../..");
const SCAN_ROOT = "apps/portal/src";
const TOKEN_FN = "eventScopeToken";
const DOCS =
  "context/knowledge/patterns/scope-keyed-form-boundary.md and " +
  "context/knowledge/anti-patterns/scope-bound-form-survives-scope-change.md";

interface AllowEntry {
  readonly file: string;
  /** The JSX element's name as written, e.g. `MenuBuilder` or `form`. */
  readonly element: string;
  readonly reason: string;
}

/** Elements that take a scope-carrying prop but hold no draft, so remounting buys nothing. */
const UNKEYED_ALLOWED: readonly AllowEntry[] = [];

interface AstNode {
  readonly type: string;
  readonly [key: string]: unknown;
}

const isNode = (value: unknown): value is AstNode =>
  typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";

const children = (node: AstNode): AstNode[] =>
  Object.values(node).flatMap((value) => (Array.isArray(value) ? value : [value]).filter(isNode));

function walk(node: AstNode, visit: (node: AstNode) => void): void {
  visit(node);
  for (const child of children(node)) walk(child, visit);
}

function parse(text: string): AstNode {
  return parseAst(text, { lang: "tsx" } as Parameters<typeof parseAst>[1]) as unknown as AstNode;
}

const isTokenCall = (node: AstNode): boolean =>
  node.type === "CallExpression" &&
  isNode(node.callee) &&
  node.callee.type === "Identifier" &&
  node.callee.name === TOKEN_FN;

interface Range {
  readonly start: number;
  readonly end: number;
}

/**
 * Token-carrying consts by name, each with the body of the function that declares it. A name only
 * counts inside that body, so a sibling component's `scopeToken` parameter is a different binding:
 * its call site is what the guard checks.
 */
type Tainted = ReadonlyMap<string, readonly Range[]>;

function isTaintedRef(node: AstNode, tainted: Tainted): boolean {
  if (node.type !== "Identifier") return false;
  const ranges = tainted.get(node.name as string);
  const at = node.start as number;
  return ranges?.some((r) => at >= r.start && at < r.end) ?? false;
}

/** True when the expression mentions the token itself: a token const or a direct `eventScopeToken(...)`. */
function mentionsToken(node: AstNode, tainted: Tainted): boolean {
  let found = false;
  walk(node, (n) => {
    if (isTokenCall(n) || isTaintedRef(n, tainted)) found = true;
  });
  return found;
}

const isBindCall = (node: AstNode): boolean =>
  node.type === "CallExpression" &&
  isNode(node.callee) &&
  node.callee.type === "MemberExpression" &&
  isNode(node.callee.property) &&
  node.callee.property.name === "bind";

/**
 * Does this expression hand the token to whatever receives it? Only shapes that pass the token on
 * count; the result of an ordinary call (`await loadRows(token)`) is data and does not.
 */
function carriesToken(node: AstNode | undefined, tainted: Tainted): boolean {
  if (!node) return false;
  switch (node.type) {
    case "Identifier":
      return isTaintedRef(node, tainted);
    case "CallExpression":
      if (isTokenCall(node)) return true;
      return isBindCall(node) && ((node.arguments as unknown[]) ?? []).some((a) => carriesToken(a as AstNode, tainted));
    case "ArrowFunctionExpression":
    case "FunctionExpression":
      return mentionsToken(node, tainted);
    case "ObjectExpression":
      return ((node.properties as AstNode[]) ?? []).some((p) =>
        carriesToken((p.type === "SpreadElement" ? p.argument : p.value) as AstNode, tainted),
      );
    case "ArrayExpression":
      return ((node.elements as (AstNode | null)[]) ?? []).some((e) => e !== null && carriesToken(e, tainted));
    case "SpreadElement":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
    case "ParenthesizedExpression":
      return carriesToken((node.argument ?? node.expression) as AstNode, tainted);
    case "MemberExpression":
      // A property or index read of a carrier (`actions.save`, `bound[0]`) hands on what it holds.
      return carriesToken(node.object as AstNode, tainted);
    case "ConditionalExpression":
      return carriesToken(node.consequent as AstNode, tainted) || carriesToken(node.alternate as AstNode, tainted);
    case "LogicalExpression":
      return carriesToken(node.left as AstNode, tainted) || carriesToken(node.right as AstNode, tainted);
    default:
      return false;
  }
}

/**
 * Is this expression the token's own value, so a key built from it changes whenever the token does?
 * Only the token (a token-value const or `eventScopeToken(...)`) and a template or `+` concatenation
 * that includes it count. A read of it (`token.length`) or anything merely carrying it (a bound
 * action, an object of actions) does not: two tokens of one length, or a new action identity, would
 * leave the key unchanged or meaningless.
 */
/** `null` or `undefined`: a branch that renders nothing scope-bound, so it cannot hold a stale key. */
function isNullish(node: AstNode): boolean {
  // Match on `raw`: a regex or bigint Literal can also serialize its `value` as null.
  if (node.type === "Literal") return node.raw === "null";
  return node.type === "Identifier" && node.name === "undefined";
}

function isTokenOrNullish(node: AstNode, values: Tainted): boolean {
  return isNullish(node) || isTokenValue(node, values);
}

function isTokenValue(node: AstNode | undefined, values: Tainted): boolean {
  if (!node) return false;
  switch (node.type) {
    case "Identifier":
      return isTaintedRef(node, values);
    case "CallExpression":
      return isTokenCall(node);
    case "TemplateLiteral":
      return ((node.expressions as AstNode[]) ?? []).some((e) => isTokenValue(e, values));
    case "BinaryExpression":
      return (
        node.operator === "+" &&
        (isTokenValue(node.left as AstNode, values) || isTokenValue(node.right as AstNode, values))
      );
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
    case "ParenthesizedExpression":
      return isTokenValue(node.expression as AstNode, values);
    case "LogicalExpression":
      // `token ?? "unresolved"`: the key still follows the token whenever there is one.
      // `enabled && token` yields the token; `token && "form"` yields the constant, so `&&` needs it on the right.
      return isTokenValue((node.operator === "&&" ? node.right : node.left) as AstNode, values);
    case "ConditionalExpression":
      // `renderable ? eventScopeToken(renderable) : null`: the token whenever the scope renders. A constant
      // string branch (`enabled ? token : "form"`) would hold the key across a scope switch, so every
      // branch must be the token or nullish, and at least one the token.
      return isTokenOrNullish(node.consequent as AstNode, values) && isTokenOrNullish(node.alternate as AstNode, values)
        ? isTokenValue(node.consequent as AstNode, values) || isTokenValue(node.alternate as AstNode, values)
        : false;
    default:
      return false;
  }
}

const FUNCTION_TYPES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

/** The names a declarator binds: `x`, or every name destructured from `{ a, b: c }` / `[d, ...e]`. */
function boundNames(id: AstNode): string[] {
  switch (id.type) {
    case "Identifier":
      return [id.name as string];
    case "ObjectPattern":
      return ((id.properties as AstNode[]) ?? []).flatMap((p) =>
        boundNames((p.type === "RestElement" ? p.argument : p.value) as AstNode),
      );
    case "ArrayPattern":
      return ((id.elements as (AstNode | null)[]) ?? []).flatMap((e) => (e ? boundNames(e) : []));
    case "AssignmentPattern":
      return boundNames(id.left as AstNode);
    case "RestElement":
      return boundNames(id.argument as AstNode);
    default:
      return [];
  }
}

interface Declarator {
  readonly names: string[];
  readonly destructured: boolean;
  readonly init: AstNode;
  readonly scope: Range;
}

function declaratorsOf(program: AstNode): Declarator[] {
  const declarators: Declarator[] = [];
  const collect = (node: AstNode, scope: Range): void => {
    const inner = FUNCTION_TYPES.has(node.type) ? { start: node.start as number, end: node.end as number } : scope;
    if (node.type === "VariableDeclarator" && isNode(node.id) && isNode(node.init)) {
      declarators.push({
        names: boundNames(node.id),
        destructured: node.id.type !== "Identifier",
        init: node.init,
        scope,
      });
    }
    for (const child of children(node)) collect(child, inner);
  };
  collect(program, { start: program.start as number, end: program.end as number });
  return declarators;
}

/** Every const whose init satisfies `test`, scoped to its declaring function, to a fixpoint. */
function taintFixpoint(declarators: Declarator[], test: (init: AstNode, tainted: Tainted) => boolean): Tainted {
  const tainted = new Map<string, Range[]>();
  const done = new Set<number>();
  let grew = true;
  while (grew) {
    grew = false;
    declarators.forEach(({ names, init, scope }, i) => {
      if (done.has(i) || !test(init, tainted)) return;
      done.add(i);
      for (const name of names) tainted.set(name, [...(tainted.get(name) ?? []), scope]);
      grew = true;
    });
  }
  return tainted;
}

/**
 * Two taint sets: `carriers`, everything that hands the token on (destructuring a carrier, e.g.
 * `const { save } = actions`, included); and `values`, consts holding the token value itself, the
 * only thing a boundary key may be built from.
 */
function taintedNames(program: AstNode): { carriers: Tainted; values: Tainted } {
  const declarators = declaratorsOf(program);
  return {
    carriers: taintFixpoint(declarators, carriesToken),
    values: taintFixpoint(
      declarators.filter((d) => !d.destructured),
      (init, values) => isTokenValue(init, values),
    ),
  };
}

const elementName = (name: unknown): string => {
  if (!isNode(name)) return "?";
  if (name.type === "JSXIdentifier") return name.name as string;
  if (name.type === "JSXMemberExpression") return `${elementName(name.object)}.${elementName(name.property)}`;
  return "?";
};

const attrValue = (attr: AstNode): AstNode | undefined => {
  const value = attr.value;
  return isNode(value) && value.type === "JSXExpressionContainer" ? (value.expression as AstNode) : undefined;
};

const attrName = (attr: AstNode): string | undefined =>
  isNode(attr.name) && attr.name.type === "JSXIdentifier" ? (attr.name.name as string) : undefined;

interface UnkeyedElement {
  readonly element: string;
  readonly line: number;
}

/**
 * JSX elements in `text` that take a token-carrying prop with no `key={token}` boundary around them.
 *
 * Inside a `<form>`, the boundary must be the form or above it: a key on the hidden scope input
 * alone remounts that input, while the form's editable siblings keep event A's draft and submit it
 * with B's scope.
 */
function findUnkeyed(text: string): UnkeyedElement[] {
  const program = parse(text);
  const { carriers, values } = taintedNames(program);
  if (carriers.size === 0 && !text.includes(`${TOKEN_FN}(`)) return [];
  const found: UnkeyedElement[] = [];
  const lineAt = (offset: unknown) => (typeof offset === "number" ? text.slice(0, offset).split("\n").length : 0);

  /** `formKeyed`: inside a `<form>`, whether a boundary covers the whole form; null outside one. */
  const visit = (node: AstNode, keyed: boolean, formKeyed: boolean | null): void => {
    let inner = keyed;
    let innerForm = formKeyed;
    if (node.type === "JSXElement" && isNode(node.openingElement)) {
      const name = elementName(node.openingElement.name);
      const attrs = ((node.openingElement.attributes as AstNode[]) ?? []).filter(isNode);
      const key = attrs.find((a) => a.type === "JSXAttribute" && attrName(a) === "key");
      inner = keyed || isTokenValue(key ? attrValue(key) : undefined, values);
      if (name === "form") innerForm = inner;
      const carries = attrs.some((a) =>
        a.type === "JSXSpreadAttribute"
          ? carriesToken(a.argument as AstNode, carriers)
          : attrName(a) !== "key" && carriesToken(attrValue(a), carriers),
      );
      if (carries && !(innerForm ?? inner)) found.push({ element: name, line: lineAt(node.start) });
    }
    for (const child of children(node)) visit(child, inner, innerForm);
  };
  visit(program, false, null);
  return found;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".tsx") && !/\.test\.tsx$/.test(entry.name) ? [path] : [];
  });
}

const allowed = (file: string, element: string) =>
  UNKEYED_ALLOWED.some((entry) => entry.file === file && entry.element === element);

describe("findUnkeyed", () => {
  it("flags a bound action outside a keyed boundary", () => {
    const src = `export default function P({ scope }) {
      const token = eventScopeToken(scope);
      return <div><Form action={save.bind(null, token)} /></div>;
    }`;
    expect(findUnkeyed(src)).toEqual([{ element: "Form", line: 3 }]);
  });

  it("accepts key={token} on the element or any ancestor", () => {
    const self = `function P({ scope }) {
      const token = eventScopeToken(scope);
      return <Form key={token} action={save.bind(null, token)} />;
    }`;
    const ancestor = `function P({ scope }) {
      const token = eventScopeToken(scope);
      return <div key={token}><section>{rows.map((r) => <Row action={edit.bind(null, token, r.id)} />)}</section></div>;
    }`;
    const inline = `function P({ scope }) {
      return <Form key={eventScopeToken(scope)} scopeToken={eventScopeToken(scope)} />;
    }`;
    expect(findUnkeyed(self)).toEqual([]);
    expect(findUnkeyed(ancestor)).toEqual([]);
    expect(findUnkeyed(inline)).toEqual([]);
  });

  it("follows the token through consts, objects, arrays, closures and spreads", () => {
    const src = `function P({ scope }) {
      const t = eventScopeToken(scope);
      const alias = t;
      const add = addRow.bind(null, alias);
      const actions = { add, remove: (id) => removeRow(t, id) };
      const list = [actions];
      return <>
        <A actions={actions} />
        <B items={list} />
        <C {...actions} />
        <D scopeToken={alias} />
      </>;
    }`;
    expect(findUnkeyed(src).map((e) => e.element)).toEqual(["A", "B", "C", "D"]);
  });

  it("does not treat data loaded with the token as carrying it", () => {
    const src = `async function P({ scope }) {
      const token = eventScopeToken(scope);
      const rows = await loadRows(token);
      return <Table rows={rows} href={"/x"} />;
    }`;
    expect(findUnkeyed(src)).toEqual([]);
  });

  it("checks a same-file sub-component at its call site, not through its own parameter", () => {
    const src = `function Rows({ scopeToken }) {
      return <form action={remove.bind(null, scopeToken)} />;
    }
    export default function P({ scope }) {
      const scopeToken = eventScopeToken(scope);
      return <><Rows key={scopeToken} scopeToken={scopeToken} /><Rows scopeToken={scopeToken} /></>;
    }`;
    expect(findUnkeyed(src)).toEqual([{ element: "Rows", line: 6 }]);
  });

  it("follows property and index reads and destructuring of a carrier (#2353 review)", () => {
    const src = `function P({ scope }) {
      const token = eventScopeToken(scope);
      const bound = { save: save.bind(null, token), rows: [remove.bind(null, token)] };
      const { save: onSave } = bound;
      return <>
        <A action={bound.save} />
        <B action={bound.rows[0]} />
        <C action={onSave} />
      </>;
    }`;
    expect(findUnkeyed(src).map((e) => e.element)).toEqual(["A", "B", "C"]);
  });

  it("requires the boundary around the whole form, not only its hidden scope input (#2353 review)", () => {
    const hiddenOnly = `function P({ scope }) {
      const token = eventScopeToken(scope);
      return <form action={saveFromFormData}>
        <input key={token} type="hidden" name="scope" value={token} />
        <input name="title" defaultValue="" />
      </form>;
    }`;
    const formKeyed = `function P({ scope }) {
      const token = eventScopeToken(scope);
      return <form key={token} action={saveFromFormData}>
        <input type="hidden" name="scope" value={token} />
        <input name="title" defaultValue="" />
      </form>;
    }`;
    expect(findUnkeyed(hiddenOnly)).toEqual([{ element: "input", line: 4 }]);
    expect(findUnkeyed(formKeyed)).toEqual([]);
  });

  it("accepts only keys built from the token value itself (#2353 review)", () => {
    const keyed = (key: string) => `function P({ scope, id }) {
      const token = eventScopeToken(scope);
      const actions = { save: save.bind(null, token) };
      return <Form key={${key}} actions={actions} />;
    }`;
    // Two tokens of one length leave this key unchanged, so the draft survives the switch.
    expect(findUnkeyed(keyed("token.length"))).toEqual([{ element: "Form", line: 4 }]);
    // A carrier is not the token: its identity says nothing about the scope.
    expect(findUnkeyed(keyed("actions"))).toEqual([{ element: "Form", line: 4 }]);
    expect(findUnkeyed(keyed("actions.save"))).toEqual([{ element: "Form", line: 4 }]);
    expect(findUnkeyed(keyed("token"))).toEqual([]);
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the placeholder is the parsed source under test.
    expect(findUnkeyed(keyed("`${id}:${token}`"))).toEqual([]);
    expect(findUnkeyed(keyed('id + ":" + token'))).toEqual([]);
    expect(findUnkeyed(keyed('token ?? "unresolved"'))).toEqual([]);
    expect(findUnkeyed(keyed("id && token"))).toEqual([]);
    // Each of these evaluates to a constant while the token changes (#2353 review, round 3).
    expect(findUnkeyed(keyed('token && "form"'))).toEqual([{ element: "Form", line: 4 }]);
    expect(findUnkeyed(keyed('id ? token : "form"'))).toEqual([{ element: "Form", line: 4 }]);
    expect(findUnkeyed(keyed('id ? "form" : token'))).toEqual([{ element: "Form", line: 4 }]);
    expect(findUnkeyed(keyed("id ? token : undefined"))).toEqual([]);
    // A token const that is null when the scope cannot render is still the token value.
    const optional = `function P({ scope, renderable, id }) {
      const token = renderable ? eventScopeToken(renderable) : null;
      return <Form key={\`\${id}:\${token}\`} action={save.bind(null, token)} />;
    }`;
    expect(findUnkeyed(optional)).toEqual([]);
  });

  it("does not count a key that ignores the token", () => {
    const src = `function P({ scope, id }) {
      const token = eventScopeToken(scope);
      return <Form key={id} action={save.bind(null, token)} />;
    }`;
    expect(findUnkeyed(src)).toEqual([{ element: "Form", line: 3 }]);
  });
});

describe("scope-bound forms remount on scope change (playa-0i3qp.11.25)", () => {
  const files = sourceFiles(SCAN_ROOT);
  const findings = files.flatMap((file) =>
    findUnkeyed(readFileSync(join(ROOT, file), "utf8")).map((hit) => ({ file, ...hit })),
  );

  it("scans the pages that bind actions to the scope token", () => {
    expect(
      files.filter((file) => readFileSync(join(ROOT, file), "utf8").includes(`${TOKEN_FN}(`)).length,
    ).toBeGreaterThan(20);
  });

  it("puts every scope-carrying element under key={token}", () => {
    const violations = findings
      .filter((hit) => !allowed(hit.file, hit.element))
      .map((hit) => `${hit.file}:${hit.line} <${hit.element}>`);
    expect(
      violations,
      `These elements take an action or prop bound to eventScopeToken(scope) but no element at or above ` +
        `them is keyed by the token, so a draft for one event survives a switch to another and submits ` +
        `into it. Put key={token} on the outermost element holding the forms, or list the element in ` +
        `UNKEYED_ALLOWED with the reason it holds no draft. See ${DOCS}.`,
    ).toEqual([]);
  });

  it("keeps every allowlist entry live and justified", () => {
    const stale = UNKEYED_ALLOWED.filter(
      (entry) => !findings.some((hit) => hit.file === entry.file && hit.element === entry.element),
    );
    expect(stale, "Remove allowlist entries that no longer match an unkeyed element").toEqual([]);
    expect(UNKEYED_ALLOWED.filter((entry) => entry.reason.trim().length < 20)).toEqual([]);
  });
});
