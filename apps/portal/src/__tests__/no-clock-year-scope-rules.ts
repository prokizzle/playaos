/**
 * The rules behind no-clock-year-scope.test.ts (playa-0i3qp.11.2.26, ADR-132). Pure functions over
 * source text, so the test can feed them both the real app files and synthetic negatives.
 *
 * They read tokens (no-clock-year-scope-tokens.ts), not raw text, so strings, template text and
 * comments never match, and they find real function bodies (no-clock-year-scope-functions.ts).
 * There is no parser dependency (#2443 review). Both helper files list their own limits.
 *
 * A `memberCampYears.year` comparison passes only when its year has one of these shapes:
 * - `scope.year` exactly, where the object's name ends in `scope`/`Scope` (`?.` allowed);
 * - an identifier whose nearest declaration before the filter, in the enclosing functions from the
 *   innermost out, is `const year = scope.year` (the whole initializer) or `const { year } = scope`
 *   / `const { year: name } = scope` (property `year`, no default, the initializer exactly a scope);
 * - a parameter of the nearest enclosing function that declares it, when that function is named
 *   with "annual" (case-insensitive), the annual branch of a scope (`loadAnnualRows(orgId, year)`).
 * A nearer declaration of the name that is not one of these shapes shadows the outer one and fails.
 * So does any write to the name between its binding and the filter (`year = 2027`, `year += 1`,
 * `year++`), in that function or a closure inside it. Every argument after the column is checked,
 * so both bounds of a `between`.
 *
 * This is a syntactic guard over tokens, not data-flow analysis. It deliberately does not catch:
 * - a write after the filter that a loop carries back to it;
 * - a destructuring assignment to the name (`[year] = rows`, `({ year } = row)`);
 * - reassigning the scope object itself (`scope = other`) before `scope.year` is read;
 * - a year passed through another function, a property or a module variable;
 * - the same name declared in a nested block, since declarations are scoped per function.
 * It also errs the other way: a closure that declares and writes its own `year` fails the outer
 * binding. Anything it cannot read as one of the shapes above fails, so the allowlist catches it.
 */
import {
  type Declaration,
  declarationsOf,
  expressionEnd,
  type FunctionSpan,
  findFunctions,
  parameterNames,
} from "./no-clock-year-scope-functions";
import { matchBrackets, type Token, tokenize } from "./no-clock-year-scope-tokens";

export type Rule = "clock-year" | "camp-year-filter";

export interface Violation {
  path: string;
  line: number;
  rule: Rule;
  text: string;
}

export interface AllowlistEntry {
  /** Repo-relative file path, exact match. */
  path: string;
  rule: Rule;
  /** Why the surface is annual-only or outside ADR-132. Must start with "ADR-132". */
  reason: string;
}

const COMPARATORS = new Set(["eq", "ne", "gt", "gte", "lt", "lte", "inArray", "notInArray", "between"]);
const CLOCK_GETTERS = new Set(["getFullYear", "getUTCFullYear"]);
const SCOPE_NAME = /[sS]cope$/;
const ANNUAL_NAME = /annual/i;
/** Template text after `${memberCampYears.year}` that makes it a comparison (`<` covers `<>`). */
const RAW_COMPARISON = /^\}\s*(?:=|!=|<|>|IN\b|BETWEEN\b|NOT\s+(?:IN|BETWEEN)\b)/i;
/** Punctuators that write the identifier before them. */
const ASSIGNMENTS = new Set([
  "=",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "**=",
  "<<=",
  ">>=",
  ">>>=",
  "&=",
  "|=",
  "^=",
  "&&=",
  "||=",
  "??=",
]);

interface Parsed {
  source: string;
  tokens: Token[];
  pairs: Map<number, number>;
  functions: FunctionSpan[];
}

function parse(source: string): Parsed {
  const tokens = tokenize(source);
  const pairs = matchBrackets(tokens);
  return { source, tokens, pairs, functions: findFunctions(tokens, pairs) };
}

const isPunct = (token: Token | undefined, text: string) => token?.kind === "punct" && token.text === text;
const isWord = (token: Token | undefined, text: string) => token?.kind === "ident" && token.text === text;

function lineAt(source: string, offset: number): number {
  return source.slice(0, offset).split("\n").length;
}

function textOf(source: string, tokens: readonly Token[], from: number, to: number): string {
  const first = tokens[from];
  const last = tokens[to];
  return first && last ? source.slice(first.start, last.start + last.text.length) : "";
}

/** `memberCampYears . year` starting at token `at`. */
function isCampYear(tokens: readonly Token[], at: number): boolean {
  return isWord(tokens[at], "memberCampYears") && isPunct(tokens[at + 1], ".") && isWord(tokens[at + 2], "year");
}

/**
 * The last token of a direct clock-year call starting at `at` (`new Date().getFullYear()`,
 * `new Date(Date.now()).getFullYear()`, or the `getUTCFullYear` forms), else -1. A year read from a
 * saved `Date` is not matched: that shape also builds today's date string, which is not a scope.
 */
function clockYearEnd(tokens: readonly Token[], at: number): number {
  if (!isWord(tokens[at], "new") || !isWord(tokens[at + 1], "Date") || !isPunct(tokens[at + 2], "(")) return -1;
  let j = at + 3;
  const nowCall = ["Date", ".", "now", "(", ")"];
  if (nowCall.every((text, k) => tokens[j + k]?.text === text)) j += nowCall.length;
  if (!isPunct(tokens[j], ")") || !isPunct(tokens[j + 1], ".")) return -1;
  const getter = tokens[j + 2];
  if (!(getter?.kind === "ident" && CLOCK_GETTERS.has(getter.text))) return -1;
  return isPunct(tokens[j + 3], "(") && isPunct(tokens[j + 4], ")") ? j + 4 : -1;
}

/** Token index of the comparison's second argument when `at` starts `eq(memberCampYears.year,`. */
function filterArgumentStart(tokens: readonly Token[], at: number): number {
  const callee = tokens[at];
  if (!(callee?.kind === "ident" && COMPARATORS.has(callee.text))) return -1;
  if (isPunct(tokens[at - 1], ".") || !isPunct(tokens[at + 1], "(")) return -1;
  return isCampYear(tokens, at + 2) && isPunct(tokens[at + 5], ",") ? at + 6 : -1;
}

/** Exactly `<scope>.year` or `<scope>?.year`. */
function isScopeMember(tokens: readonly Token[]): boolean {
  const [object, dot, year] = tokens;
  return (
    tokens.length === 3 &&
    object?.kind === "ident" &&
    SCOPE_NAME.test(object.text) &&
    (isPunct(dot, ".") || isPunct(dot, "?.")) &&
    isWord(year, "year")
  );
}

/** The functions whose body holds token `at`, innermost first. */
function enclosing(functions: readonly FunctionSpan[], at: number): FunctionSpan[] {
  return functions.filter((fn) => fn.bodyStart <= at && at <= fn.bodyEnd).sort((a, b) => b.bodyStart - a.bodyStart);
}

/** Whether token `j` writes identifier `name`: `name = …`, `name += …`, `name++` or `++name`. */
function writesAt(tokens: readonly Token[], j: number, name: string): boolean {
  if (!isWord(tokens[j], name) || isPunct(tokens[j - 1], ".") || isPunct(tokens[j - 1], "?.")) return false;
  const after = tokens[j + 1];
  if (after?.kind === "punct" && (ASSIGNMENTS.has(after.text) || after.text === "++" || after.text === "--")) {
    return true;
  }
  return isPunct(tokens[j - 1], "++") || isPunct(tokens[j - 1], "--");
}

/** Whether `name` is written anywhere in tokens `[from, to]`, closures included. */
function writtenBetween(tokens: readonly Token[], name: string, from: number, to: number): boolean {
  for (let j = from; j <= to; j += 1) if (writesAt(tokens, j, name)) return true;
  return false;
}

/** Whether a declaration's initializer is the scope's year, in one of the accepted shapes. */
function isScopeYearDeclaration(declared: Declaration): boolean {
  if (declared.property === null) return isScopeMember(declared.init);
  const [object] = declared.init;
  return (
    declared.property === "year" &&
    !declared.hasDefault &&
    declared.init.length === 1 &&
    object?.kind === "ident" &&
    SCOPE_NAME.test(object.text)
  );
}

/** Whether identifier `name`, used at token `at`, resolves to the rendered scope's year. */
function resolvesToScopeYear(parsed: Parsed, name: string, at: number): boolean {
  const { tokens, pairs, functions } = parsed;
  for (const fn of enclosing(functions, at)) {
    const nested = functions.filter((f) => f !== fn && f.paramsStart > fn.bodyStart && f.bodyEnd <= fn.bodyEnd);
    const declared = declarationsOf(tokens, pairs, { from: fn.bodyStart, to: at - 1, skip: nested }, name).at(-1);
    if (declared) return isScopeYearDeclaration(declared) && !writtenBetween(tokens, name, declared.at + 1, at - 1);
    if (parameterNames(tokens, fn).includes(name)) {
      return ANNUAL_NAME.test(fn.name) && !writtenBetween(tokens, name, fn.bodyStart, at - 1);
    }
  }
  return false;
}

/** Whether the year tokens reaching a `memberCampYears.year` filter come from the rendered scope. */
function isScopeYear(parsed: Parsed, argument: readonly Token[], at: number): boolean {
  if (isScopeMember([...argument])) return true;
  const [only] = argument;
  return argument.length === 1 && only?.kind === "ident" && resolvesToScopeYear(parsed, only.text, at);
}

/** Every violation in one file's source. `path` is repo-relative and is echoed in each result. */
export function scanSource(path: string, raw: string): Violation[] {
  const parsed = parse(raw);
  const { tokens } = parsed;
  const found: Violation[] = [];
  const report = (rule: Rule, from: number, to: number, text = textOf(raw, tokens, from, to)) =>
    found.push({ path, line: lineAt(raw, tokens[from]?.start ?? 0), rule, text });
  tokens.forEach((token, at) => {
    const clockEnd = clockYearEnd(tokens, at);
    if (clockEnd !== -1) report("clock-year", at, clockEnd);
    // Every argument after the column: both bounds of a `between`, not only the first.
    let argStart = filterArgumentStart(tokens, at);
    while (argStart !== -1) {
      const argEnd = expressionEnd(tokens, argStart);
      if (!isScopeYear(parsed, tokens.slice(argStart, argEnd + 1), argStart)) {
        report("camp-year-filter", at, argEnd, `memberCampYears.year, ${textOf(raw, tokens, argStart, argEnd)}`);
      }
      argStart = isPunct(tokens[argEnd + 1], ",") ? argEnd + 2 : -1;
    }
    // A raw `sql` template comparing `${memberCampYears.year}` always needs an allowlist row.
    const after = tokens[at + 4];
    if (token.kind === "template" && isCampYear(tokens, at + 1) && after?.kind === "template") {
      if (RAW_COMPARISON.test(after.text)) report("camp-year-filter", at + 1, at + 4);
    }
  });
  return found;
}

/** How many `memberCampYears.year` comparisons the file has, accepted or not. */
export function countCampYearFilters(raw: string): number {
  const tokens = tokenize(raw);
  return tokens.filter((_token, at) => filterArgumentStart(tokens, at) !== -1).length;
}
