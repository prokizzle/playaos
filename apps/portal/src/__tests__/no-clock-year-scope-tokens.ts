/**
 * A small TypeScript/TSX tokenizer for no-clock-year-scope-rules.ts (playa-0i3qp.11.2.26). It
 * keeps code tokens and drops comments and string contents. A template literal becomes `template`
 * chunks around its `${ … }` code, which is tokenized as code.
 *
 * Limits, accepted for a test guard (no parser dependency, #2443 review):
 * - A `'` or `"` string ends at a newline if it is not closed first. That way an apostrophe in JSX
 *   text (`<p>Don't</p>`) costs only the rest of its own line.
 * - `/` starts a regular expression only after an operator, an opening bracket, or a keyword such
 *   as `return`. After `<` it is a JSX closing tag. Everywhere else it is division.
 * - `//` inside JSX text (a URL) reads as a comment to the end of the line.
 */

export type TokenKind = "ident" | "punct" | "string" | "number" | "template" | "regex";

export interface Token {
  kind: TokenKind;
  text: string;
  /** Offset of the token's first character in the source. */
  start: number;
}

const PUNCTUATORS = [
  ">>>=",
  "...",
  "===",
  "!==",
  "**=",
  "<<=",
  ">>=",
  "&&=",
  "||=",
  "??=",
  ">>>",
  "=>",
  "?.",
  "==",
  "!=",
  "<=",
  ">=",
  "&&",
  "||",
  "??",
  "++",
  "--",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "<<",
  ">>",
  "**",
];

const REGEX_AFTER_KEYWORD = new Set([
  "return",
  "typeof",
  "case",
  "in",
  "of",
  "delete",
  "void",
  "throw",
  "new",
  "else",
  "do",
  "await",
  "yield",
]);

const IDENT_START = /[A-Za-z_$#]/;
const IDENT_PART = /[\w$]/;

/** Index of the next newline at or after `from`, or the end of the source. */
function lineEnd(source: string, from: number): number {
  const end = source.indexOf("\n", from);
  return end === -1 ? source.length : end;
}

/** The end (exclusive) of a quoted string starting at `start`; stops at a newline if unclosed. */
function readQuoted(source: string, start: number): number {
  const quote = source[start];
  for (let i = start + 1; i < source.length; i += 1) {
    if (source[i] === "\\") i += 1;
    else if (source[i] === quote) return i + 1;
    else if (source[i] === "\n") return i;
  }
  return source.length;
}

/** The end (exclusive) of a regex literal starting at `start`, with its flags; stops at a newline. */
function readRegex(source: string, start: number): number {
  let inClass = false;
  for (let i = start + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "\\") i += 1;
    else if (ch === "\n") return i;
    else if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    else if (ch === "/" && !inClass) {
      let end = i + 1;
      while (end < source.length && /[a-z]/i.test(source[end] ?? "")) end += 1;
      return end;
    }
  }
  return source.length;
}

function startsRegex(previous: Token | undefined): boolean {
  if (!previous) return true;
  if (previous.kind === "ident") return REGEX_AFTER_KEYWORD.has(previous.text);
  if (previous.kind !== "punct") return false;
  return ![")", "]", "}", "<"].includes(previous.text);
}

/** Read template text from `start` (just after a backtick or a closing `}`) to `` ` `` or `${`. */
function readTemplateChunk(source: string, start: number): { end: number; opensExpression: boolean } {
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === "\\") i += 1;
    else if (source[i] === "`") return { end: i + 1, opensExpression: false };
    else if (source[i] === "$" && source[i + 1] === "{") return { end: i + 2, opensExpression: true };
  }
  return { end: source.length, opensExpression: false };
}

/** Tokenize `source`. A template's `${` and its closing `}` are not emitted, so brackets stay paired. */
export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  // One entry per open `{`: true when it is a template's `${`, whose `}` resumes the template.
  const braces: boolean[] = [];
  const pushChunk = (from: number, chunk: { end: number; opensExpression: boolean }) => {
    tokens.push({ kind: "template", text: source.slice(from, chunk.end), start: from });
    if (chunk.opensExpression) braces.push(true);
    return chunk.end;
  };
  let i = 0;
  while (i < source.length) {
    const ch = source[i] ?? "";
    const next = source[i + 1];
    if (/\s/.test(ch)) i += 1;
    else if (ch === "/" && next === "/") i = lineEnd(source, i);
    else if (ch === "/" && next === "*") {
      const close = source.indexOf("*/", i + 2);
      i = close === -1 ? source.length : close + 2;
    } else if (ch === "'" || ch === '"') {
      const end = readQuoted(source, i);
      tokens.push({ kind: "string", text: source.slice(i, end), start: i });
      i = end;
    } else if (ch === "`") i = pushChunk(i, readTemplateChunk(source, i + 1));
    else if (ch === "}" && braces.at(-1) === true) {
      braces.pop();
      i = pushChunk(i, readTemplateChunk(source, i + 1));
    } else if (IDENT_START.test(ch)) {
      let end = i + 1;
      while (end < source.length && IDENT_PART.test(source[end] ?? "")) end += 1;
      tokens.push({ kind: "ident", text: source.slice(i, end), start: i });
      i = end;
    } else if (/\d/.test(ch) || (ch === "." && /\d/.test(next ?? ""))) {
      let end = i + 1;
      while (end < source.length && /[\w.]/.test(source[end] ?? "")) end += 1;
      tokens.push({ kind: "number", text: source.slice(i, end), start: i });
      i = end;
    } else if (ch === "/" && startsRegex(tokens.at(-1))) {
      const end = readRegex(source, i);
      tokens.push({ kind: "regex", text: source.slice(i, end), start: i });
      i = end;
    } else {
      const text = PUNCTUATORS.find((op) => source.startsWith(op, i)) ?? ch;
      if (text === "{") braces.push(false);
      else if (text === "}") braces.pop();
      tokens.push({ kind: "punct", text, start: i });
      i += text.length;
    }
  }
  return tokens;
}

/** For each `(`, `[` and `{` token, the index of its closing token, and the reverse. */
export function matchBrackets(tokens: readonly Token[]): Map<number, number> {
  const pairs = new Map<number, number>();
  const open: number[] = [];
  const closer: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  tokens.forEach((token, index) => {
    if (token.kind !== "punct") return;
    if (token.text === "(" || token.text === "[" || token.text === "{") open.push(index);
    else if (closer[token.text]) {
      // An unbalanced close (a misread line) is skipped rather than pairing the wrong brackets.
      const last = open.at(-1);
      if (last === undefined || tokens[last]?.text !== closer[token.text]) return;
      open.pop();
      pairs.set(last, index);
      pairs.set(index, last);
    }
  });
  return pairs;
}
