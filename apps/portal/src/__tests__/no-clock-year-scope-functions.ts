/**
 * Functions, parameters and variable declarations over the tokens of no-clock-year-scope-tokens.ts,
 * for no-clock-year-scope-rules.ts (playa-0i3qp.11.2.26).
 *
 * Recognized functions: `function` declarations and expressions, arrow functions (block or
 * expression body), and methods (`name(…) {`). A name comes from the declaration, the
 * `const name =` it is assigned to, or an object key. Limits: declarations are scoped per
 * function, not per block; destructured parameters bind nothing; a return type is skipped by
 * bracket depth, with a type literal recognized after `:`, `<`, `|`, `&`, `,`, `(` or `[`.
 */
import type { Token } from "./no-clock-year-scope-tokens";

export interface FunctionSpan {
  name: string;
  /** Token index of the first parameter token (or the single arrow parameter). */
  paramsStart: number;
  /** Token index of the last parameter-list token (the `)`, or the single arrow parameter). */
  paramsEnd: number;
  bodyStart: number;
  /** Token index of the body's last token (its `}`, or the last expression-body token). */
  bodyEnd: number;
}

export interface Declaration {
  /** Token index of the bound name. */
  at: number;
  /** For a destructured binding, the property it reads (`year` for `{ year }`), else null. */
  property: string | null;
  /** True when a destructured element carries a default (`{ year = 2026 }`). */
  hasDefault: boolean;
  /** The initializer's tokens, for a destructuring the object it destructures. */
  init: Token[];
}

const NOT_METHODS = new Set(["if", "for", "while", "switch", "catch", "with", "function", "return", "typeof"]);
const TYPE_LITERAL_AFTER = new Set([":", "<", "|", "&", ",", "(", "["]);
const DECLARE = new Set(["const", "let", "var"]);

const is = (token: Token | undefined, text: string) => token?.kind === "punct" && token.text === text;
const isIdent = (token: Token | undefined) => token?.kind === "ident";

/** The `{` of the body after a parameter list closed at `close`, skipping a return type; or -1. */
function bodyAfter(tokens: readonly Token[], pairs: Map<number, number>, close: number): number {
  let j = close + 1;
  if (is(tokens[j], "{")) return j;
  if (!is(tokens[j], ":")) return -1;
  for (j += 1; j < tokens.length; j += 1) {
    const token = tokens[j];
    if (is(token, "{")) {
      if (!TYPE_LITERAL_AFTER.has(tokens[j - 1]?.text ?? "")) return j;
      j = pairs.get(j) ?? j;
    } else if (is(token, "(") || is(token, "[")) j = pairs.get(j) ?? j;
    else if (is(token, ";") || is(token, ")") || is(token, ",") || is(token, "=>") || is(token, "=")) return -1;
  }
  return -1;
}

/** The name an arrow or function expression starting at `head` is assigned to, else "". */
function assignedName(tokens: readonly Token[], head: number): string {
  let j = head - 1;
  if (isIdent(tokens[j]) && tokens[j]?.text === "async") j -= 1;
  if (is(tokens[j], "=") && isIdent(tokens[j - 1]) && DECLARE.has(tokens[j - 2]?.text ?? "")) {
    return tokens[j - 1]?.text ?? "";
  }
  if (is(tokens[j], ":") && isIdent(tokens[j - 1])) return tokens[j - 1]?.text ?? "";
  return "";
}

/** Where an expression starting at `start` ends: before a `,`/`;` or a close at its depth. */
export function expressionEnd(tokens: readonly Token[], start: number): number {
  let depth = 0;
  for (let j = start; j < tokens.length; j += 1) {
    const text = tokens[j]?.kind === "punct" ? tokens[j]?.text : "";
    if (text === "(" || text === "[" || text === "{") depth += 1;
    else if (text === ")" || text === "]" || text === "}") {
      if (depth === 0) return j - 1;
      depth -= 1;
    } else if ((text === "," || text === ";") && depth === 0) return j - 1;
  }
  return tokens.length - 1;
}

/** The `[first, last]` token indexes of an arrow's parameters: `x =>`, `(…) =>` or `(…): Type =>`. */
function arrowParams(tokens: readonly Token[], pairs: Map<number, number>, arrow: number): [number, number] | null {
  const paired = (close: number): [number, number] | null => {
    const open = pairs.get(close);
    return open === undefined ? null : [open, close];
  };
  if (is(tokens[arrow - 1], ")")) return paired(arrow - 1);
  // A return type: walk back over it to a `)` followed by `:`, stopping at a statement boundary.
  for (let j = arrow - 1; j >= 0; j -= 1) {
    const token = tokens[j];
    if (is(token, ")") && is(tokens[j + 1], ":")) return paired(j);
    if (is(token, "}") || is(token, "]") || is(token, ")")) j = pairs.get(j) ?? j;
    else if (is(token, ";") || is(token, "{") || is(token, "=") || is(token, "=>")) break;
  }
  return isIdent(tokens[arrow - 1]) ? [arrow - 1, arrow - 1] : null;
}

function arrowAt(tokens: readonly Token[], pairs: Map<number, number>, arrow: number): FunctionSpan | null {
  const params = arrowParams(tokens, pairs, arrow);
  if (!params) return null;
  const [paramsStart, paramsEnd] = params;
  const bodyStart = arrow + 1;
  const bodyEnd = is(tokens[bodyStart], "{") ? (pairs.get(bodyStart) ?? -1) : expressionEnd(tokens, bodyStart);
  if (bodyEnd < bodyStart) return null;
  return { name: assignedName(tokens, paramsStart), paramsStart, paramsEnd, bodyStart, bodyEnd };
}

function functionKeywordAt(tokens: readonly Token[], pairs: Map<number, number>, at: number): FunctionSpan | null {
  let j = at + 1;
  if (is(tokens[j], "*")) j += 1;
  const ownName = isIdent(tokens[j]) ? (tokens[j]?.text ?? "") : "";
  if (ownName) j += 1;
  if (is(tokens[j], "<")) while (j < tokens.length && !is(tokens[j], "(")) j += 1;
  const close = is(tokens[j], "(") ? pairs.get(j) : undefined;
  if (close === undefined) return null;
  const bodyStart = bodyAfter(tokens, pairs, close);
  const bodyEnd = bodyStart === -1 ? undefined : pairs.get(bodyStart);
  if (bodyEnd === undefined) return null;
  return { name: ownName || assignedName(tokens, at), paramsStart: j, paramsEnd: close, bodyStart, bodyEnd };
}

function methodAt(tokens: readonly Token[], pairs: Map<number, number>, at: number): FunctionSpan | null {
  const token = tokens[at];
  if (!isIdent(token) || NOT_METHODS.has(token?.text ?? "") || !is(tokens[at + 1], "(")) return null;
  if (is(tokens[at - 1], ".") || is(tokens[at - 1], "?.") || tokens[at - 1]?.text === "new") return null;
  const close = pairs.get(at + 1);
  if (close === undefined) return null;
  const bodyStart = bodyAfter(tokens, pairs, close);
  const bodyEnd = bodyStart === -1 ? undefined : pairs.get(bodyStart);
  if (bodyEnd === undefined) return null;
  return { name: token?.text ?? "", paramsStart: at + 1, paramsEnd: close, bodyStart, bodyEnd };
}

/** Every function in the token stream. */
export function findFunctions(tokens: readonly Token[], pairs: Map<number, number>): FunctionSpan[] {
  const found: FunctionSpan[] = [];
  tokens.forEach((token, index) => {
    const span =
      token.kind === "ident" && token.text === "function"
        ? functionKeywordAt(tokens, pairs, index)
        : is(token, "=>")
          ? arrowAt(tokens, pairs, index)
          : methodAt(tokens, pairs, index);
    if (span) found.push(span);
  });
  return found;
}

/** The plain identifier parameters of `fn` (destructured parameters bind nothing here). */
export function parameterNames(tokens: readonly Token[], fn: FunctionSpan): string[] {
  if (fn.paramsStart === fn.paramsEnd) return [tokens[fn.paramsStart]?.text ?? ""];
  const names: string[] = [];
  let depth = 0;
  let atElementStart = true;
  for (let j = fn.paramsStart + 1; j < fn.paramsEnd; j += 1) {
    const token = tokens[j];
    const text = token?.kind === "punct" ? token.text : "";
    if (text === "(" || text === "[" || text === "{" || text === "<") depth += 1;
    else if (text === ")" || text === "]" || text === "}" || text === ">") depth -= 1;
    if (depth === 0 && text === ",") atElementStart = true;
    else if (atElementStart && depth === 0 && isIdent(token)) {
      if (!["public", "private", "protected", "readonly"].includes(token?.text ?? "")) {
        names.push(token?.text ?? "");
        atElementStart = false;
      }
    } else if (atElementStart && text !== "...") atElementStart = false;
  }
  return names;
}

/** The tokens from `start` up to a top-level `,` or `;`, or the end of the enclosing bracket. */
function initializer(tokens: readonly Token[], start: number): { init: Token[]; end: number } {
  const end = expressionEnd(tokens, start);
  return { init: tokens.slice(start, end + 1), end };
}

/** Index of the `=` after a binding that ends at `from - 1`, skipping a type annotation; or -1. */
function equalsAfter(tokens: readonly Token[], pairs: Map<number, number>, from: number): number {
  for (let j = from; j < tokens.length; j += 1) {
    if (is(tokens[j], "=")) return j;
    if (is(tokens[j], ";") || is(tokens[j], ",") || is(tokens[j], ")")) return -1;
    if (is(tokens[j], "(") || is(tokens[j], "[") || is(tokens[j], "{")) j = pairs.get(j) ?? j;
  }
  return -1;
}

/** The elements of an object pattern `{ … }` between `open` and its match. */
function patternElements(tokens: readonly Token[], pairs: Map<number, number>, open: number) {
  const close = pairs.get(open) ?? open;
  const elements: { at: number; property: string; hasDefault: boolean }[] = [];
  let j = open + 1;
  while (j < close) {
    if (is(tokens[j], "...")) j += 2;
    else if (isIdent(tokens[j])) {
      const key = tokens[j]?.text ?? "";
      const renamed = is(tokens[j + 1], ":") && isIdent(tokens[j + 2]);
      const at = renamed ? j + 2 : j;
      elements.push({ at, property: key, hasDefault: is(tokens[at + 1], "=") });
      j = at + 1;
    }
    while (j < close && !is(tokens[j], ",")) j = (pairs.get(j) ?? j) + 1;
    j += 1;
  }
  return { elements, close };
}

/** `const`/`let`/`var` declarations in `[from, to]` that bind `name`, nested functions excluded. */
export function declarationsOf(
  tokens: readonly Token[],
  pairs: Map<number, number>,
  range: { from: number; to: number; skip: readonly FunctionSpan[] },
  name: string,
): Declaration[] {
  const found: Declaration[] = [];
  for (let j = range.from; j <= range.to; j += 1) {
    const nested = range.skip.find((fn) => fn.paramsStart <= j && j <= fn.bodyEnd);
    if (nested) {
      j = nested.bodyEnd;
      continue;
    }
    if (!(isIdent(tokens[j]) && DECLARE.has(tokens[j]?.text ?? ""))) continue;
    let k = j + 1;
    // One or more declarators: `const a = 1, b = scope.year;`.
    while (k <= range.to) {
      let bound: { at: number; property: string | null; hasDefault: boolean }[] = [];
      let afterBinding = k + 1;
      if (isIdent(tokens[k])) bound = [{ at: k, property: null, hasDefault: false }];
      else if (is(tokens[k], "{")) {
        const pattern = patternElements(tokens, pairs, k);
        bound = pattern.elements;
        afterBinding = pattern.close + 1;
      } else if (is(tokens[k], "[")) afterBinding = (pairs.get(k) ?? k) + 1;
      else break;
      const equals = equalsAfter(tokens, pairs, afterBinding);
      if (equals === -1) break;
      const { init, end } = initializer(tokens, equals + 1);
      for (const element of bound) {
        if (tokens[element.at]?.text === name) found.push({ ...element, init });
      }
      if (!is(tokens[end + 1], ",")) break;
      k = end + 2;
    }
  }
  return found;
}
