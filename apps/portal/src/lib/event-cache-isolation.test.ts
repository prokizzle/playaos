// @vitest-environment node
/**
 * Event cache isolation (playa-0i3qp.11.4.3).
 *
 * Portal invalidation is path-based (`invalidate.*` → `revalidatePath`), and the selected
 * event arrives per request in the `x-playaos-event-id` header that middleware sets after
 * stripping any client-supplied copy. A path is shared by every event, so event isolation
 * holds only while:
 *   1. no route that reads event context opts into static or ISR caching, and
 *   2. no data cache (`unstable_cache`, `"use cache"`, React `cache`) holds event-scoped data
 *      under a key that omits the event.
 * These checks fail when a change breaks either rule, so the author has to key the cache by
 * event (or prove it event-agnostic) before it can serve one event's data to another.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const { mockHeaders, mockResolveEventContextSelection } = vi.hoisted(() => ({
  mockHeaders: vi.fn(),
  mockResolveEventContextSelection: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: mockHeaders }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("@playa-os/portal-auth", () => ({ resolveEventContextSelection: mockResolveEventContextSelection }));

import { getRequestEventContext } from "./request-event-context";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const PORTAL_APP = join(REPO, "apps/portal/src/app");
const CACHE_ROOTS = [
  "apps/portal/src",
  "packages/portal-auth/src",
  "packages/portal-data/src",
  "packages/portal-infra/src",
].map((p) => join(REPO, p));

/**
 * Every data-cache site the portal stack has today, counted per file, all keyed by org (or global),
 * none by event. A new site (including a second one in a reviewed file), or a reviewed file starting
 * to touch events, fails the test below until reviewed.
 */
const REVIEWED_EVENT_AGNOSTIC_CACHES: Record<string, number> = {
  "apps/portal/src/lib/content/get-org-content.ts": 1,
  "apps/portal/src/lib/org-for-host.ts": 1,
  "packages/portal-data/src/camp-services/index.ts": 1,
  "packages/portal-data/src/shifts/roles.ts": 1,
};

const EVENT_REFERENCE = /\beventId\b|\bevent_id\b|x-playaos-event|getRequestEventContext/;
const SEGMENT_FILE = /^(?:layout|page|template|route|default)\.tsx?$/;

// Patterns below run on masked source (see `maskSource`), where every string literal is `"<n>"`.
// `\b` keeps `unstable_cache(` from also counting as `cache(`.
// Calls may carry explicit type arguments (`unstable_cache<typeof load>(...)`), with one
// level of nesting inside the angle brackets.
const TYPE_ARGS = "(?:<[^<>]*(?:<[^<>]*>[^<>]*)*>)?";
const CACHE_CALL = new RegExp(String.raw`\b(?:unstable_cache|cache)\s*${TYPE_ARGS}\s*\(`, "g");
// An aliased import (`cache as memo`), whose calls would otherwise go unseen.
const CACHE_ALIAS = /\b(?:unstable_)?cache\s+as\s+(\w+)/g;
// A string literal in statement position, i.e. a directive candidate.
const STATEMENT_STRING = /(?:^|[;{}])\s*"(\d+)"/g;
// A segment config export, with or without a type annotation.
const SEGMENT_CONFIG = /\bexport\s+const\s+(dynamic|revalidate)\s*(?::[^=]*)?=\s*(?:"(\d+)"|([1-9]))/g;

interface MaskedSource {
  code: string;
  strings: string[];
}

/**
 * Reduces source to code the checks can trust: comments are dropped and each string literal
 * becomes a `"<n>"` placeholder whose text is `strings[n]`; template literal text is masked the
 * same way while `${...}` expressions stay as code, so `cache(` or `"use cache"` inside a comment
 * or literal text is not mistaken for a cache. Quoted strings end at a line break, so
 * a stray quote (say, inside a regex literal) can mask at most the rest of its line.
 */
function maskSource(source: string): MaskedSource {
  const strings: string[] = [];
  return { code: maskInto(source, strings), strings };
}

/**
 * The masking walk, split out so template interpolations can be masked recursively against the
 * same placeholder table: literal template text becomes a placeholder, but `${...}` expressions
 * stay in the code, so a cache call inside an interpolation is still counted.
 */
function maskInto(source: string, strings: string[]): string {
  const placeholder = (text: string) => `"${strings.push(text) - 1}"`;
  let code = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "/" && source[i + 1] === "/") {
      const end = source.indexOf("\n", i);
      i = end === -1 ? source.length : end;
    } else if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
      code += " ";
    } else if (ch === '"' || ch === "'") {
      let j = i + 1;
      let text = "";
      while (j < source.length && source[j] !== ch && source[j] !== "\n") {
        text += source[j] === "\\" ? (source[++j] ?? "") : source[j];
        j++;
      }
      code += placeholder(text);
      i = j + 1;
    } else if (ch === "`") {
      // Template literal: mask each literal chunk, keep interpolation expressions as code.
      let j = i + 1;
      let chunkStart = j;
      const flushChunk = (end: number) => {
        if (end > chunkStart) code += placeholder(source.slice(chunkStart, end));
      };
      while (j < source.length && source[j] !== "`") {
        if (source[j] === "\\") {
          j += 2;
        } else if (source[j] === "$" && source[j + 1] === "{") {
          flushChunk(j);
          // Find the interpolation's closing brace, skipping nested braces and strings.
          let depth = 1;
          let k = j + 2;
          const exprStart = k;
          while (k < source.length && depth > 0) {
            const c = source[k];
            if (c === "\\") k++;
            else if (c === '"' || c === "'" || c === "`") {
              const quote = c;
              k++;
              while (k < source.length && source[k] !== quote) {
                if (source[k] === "\\") k++;
                k++;
              }
            } else if (c === "{") depth++;
            else if (c === "}") depth--;
            k++;
          }
          code += ` ${maskInto(source.slice(exprStart, k - 1), strings)} `;
          j = k;
          chunkStart = j;
        } else {
          j++;
        }
      }
      flushChunk(j);
      i = j + 1;
    } else {
      code += ch;
      i++;
    }
  }
  return code;
}

function countUseCacheDirectives({ code, strings }: MaskedSource): number {
  return [...code.matchAll(STATEMENT_STRING)].filter(([, n]) => /^use cache(?::|$)/.test(strings[Number(n)] ?? ""))
    .length;
}

function countCacheSites(source: string): number {
  const masked = maskSource(source);
  const aliases = [...new Set([...masked.code.matchAll(CACHE_ALIAS)].map(([, alias]) => alias))].filter(
    (alias) => alias !== "cache" && alias !== "unstable_cache",
  );
  const aliasCalls = aliases.reduce(
    (sum, alias) => sum + (masked.code.match(new RegExp(String.raw`\b${alias}\s*${TYPE_ARGS}\s*\(`, "g"))?.length ?? 0),
    0,
  );
  return (masked.code.match(CACHE_CALL)?.length ?? 0) + aliasCalls + countUseCacheDirectives(masked);
}

function optsIntoStaticCaching(source: string): boolean {
  const masked = maskSource(source);
  if (countUseCacheDirectives(masked) > 0) return true;
  return [...masked.code.matchAll(SEGMENT_CONFIG)].some(([, name, stringIndex, digit]) =>
    name === "dynamic" ? masked.strings[Number(stringIndex)] === "force-static" : digit !== undefined,
  );
}

const walkedDirs = new Map<string, string[]>();
const fileContents = new Map<string, string>();

/** Non-test `.ts`/`.tsx` files under `dir`, walked once per directory for the whole file. */
function sourceFiles(dir: string): string[] {
  const cached = walkedDirs.get(dir);
  if (cached) return cached;
  const files = readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test(?:-harness)?\.tsx?$/.test(name) ? [path] : [];
  });
  walkedDirs.set(dir, files);
  return files;
}

function read(path: string): string {
  const cached = fileContents.get(path);
  if (cached !== undefined) return cached;
  const source = readFileSync(path, "utf8");
  fileContents.set(path, source);
  return source;
}

const rel = (path: string) => relative(REPO, path);

/**
 * Files checked for static or ISR opt-ins on behalf of an event-aware file: the segment files of
 * each ancestor directory, plus every source file in its own subtree. The subtree is included whole,
 * not filtered to segment files, so a nested route, or a module a segment re-exports its config
 * from, cannot opt the event-aware tree into caching unnoticed.
 */
function filesGoverning(eventFile: string): string[] {
  const ancestors: string[] = [];
  for (let dir = dirname(eventFile); dir.startsWith(PORTAL_APP); dir = dirname(dir)) {
    ancestors.push(
      ...readdirSync(dir)
        .filter((name) => SEGMENT_FILE.test(name))
        .map((name) => join(dir, name)),
    );
  }
  return [...ancestors, ...sourceFiles(dirname(eventFile))];
}

describe("event cache isolation", () => {
  it("keeps event-aware routes, their ancestor layouts and their subtrees out of static and ISR caching", () => {
    const eventFiles = sourceFiles(PORTAL_APP).filter((f) => EVENT_REFERENCE.test(read(f)));
    expect(eventFiles.length).toBeGreaterThan(0);

    const governing = new Set(eventFiles.flatMap(filesGoverning));
    const staticOptIns = [...governing].filter((f) => optsIntoStaticCaching(read(f))).map(rel);
    expect(staticOptIns).toEqual([]);
  });

  it("allows data caches only where reviewed as event-agnostic", () => {
    const cacheSites = Object.fromEntries(
      CACHE_ROOTS.flatMap(sourceFiles)
        .filter((f) => !f.endsWith("cache/invalidate.ts"))
        .map((f) => [rel(f), countCacheSites(read(f))] as const)
        .filter(([, count]) => count > 0),
    );

    expect(cacheSites).toEqual(REVIEWED_EVENT_AGNOSTIC_CACHES);
    for (const file of Object.keys(REVIEWED_EVENT_AGNOSTIC_CACHES)) {
      expect(read(join(REPO, file)), file).not.toMatch(EVENT_REFERENCE);
    }
  });

  it.each([
    ["a second cache in one file", "const a = unstable_cache(load, ['a']);\nconst b = unstable_cache(load, ['b']);", 2],
    ["React cache with a named callback", "export const get = cache(loadShifts);", 1],
    ["React cache with a bare async arrow", "export const get = cache(async orgId => loadShifts(orgId));", 1],
    ["the use cache directive", '"use cache";\nexport async function get() {}', 1],
    ["an import only", 'import { unstable_cache } from "next/cache";', 0],
    ["an aliased import with no calls", 'import { unstable_cache as memoize } from "next/cache";', 0],
    [
      "two caches through one alias",
      'import { unstable_cache as memoize } from "next/cache";\nconst a = memoize(load, ["a"]);\nconst b = memoize(load, ["b"]);',
      2,
    ],
    ["cache( inside a line comment", "// wrap this in cache(load) later\nconst a = load;", 0],
    ["cache( inside a block comment", "/* unstable_cache(load) was removed */\nconst a = load;", 0],
    ["the use cache directive inside a comment", '// "use cache";\nexport async function get() {}', 0],
    ["use cache as a string argument", 'log("use cache");\nconst note = "wrap with cache(fn)";', 0],
    ["cache( inside a template literal", "const note = `call cache(fn) here`;", 0],
    [
      "a cache call with type arguments",
      "export const get = unstable_cache<typeof loadEventData>(loadEventData, ['event']);",
      1,
    ],
    [
      "an aliased cache call with type arguments",
      'import { unstable_cache as memoize } from "next/cache";\nconst a = memoize<typeof load>(load, ["a"]);',
      1,
    ],
    [
      "a cache call inside a template interpolation",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture source intentionally contains a template interpolation
      "export async function get() { return `${await unstable_cache(loadEvent, ['event'])()}`; }",
      1,
    ],
  ])("counts %s", (_label, source, expected) => {
    expect(countCacheSites(source)).toBe(expected);
  });

  it.each([
    ["revalidate", "export const revalidate = 60;", true],
    ["typed revalidate", "export const revalidate: number = 60;", true],
    ["force-static", 'export const dynamic = "force-static";', true],
    ["typed force-static", 'export const dynamic: "force-static" = "force-static";', true],
    ["the use cache directive", "'use cache';\nexport default async function Page() {}", true],
    ["force-dynamic", 'export const dynamic = "force-dynamic";', false],
    ["revalidate 0", "export const revalidate = 0;", false],
    ["a commented-out revalidate", "// export const revalidate = 60;", false],
    ["force-static inside a string", "const doc = \"export const dynamic = 'force-static'\";", false],
  ])("treats %s as a static opt-in: %s", (_label, source, expected) => {
    expect(optsIntoStaticCaching(source)).toBe(expected);
  });
});

describe("request event context across requests on one path", () => {
  const actor = { orgId: "org-1", profileId: "profile-1", role: "member" };

  beforeEach(() => vi.clearAllMocks());

  it("resolves each request's own event instead of reusing an earlier one", async () => {
    mockResolveEventContextSelection.mockImplementation(async (_actor, selection: { eventId: string }) => ({
      id: selection.eventId,
      orgId: "org-1",
    }));
    for (const eventId of ["event-a", "event-b"]) {
      mockHeaders.mockResolvedValueOnce(
        new Headers({ "x-playaos-event-id": eventId, "x-playaos-event-context-source": "url" }),
      );
    }

    const first = await getRequestEventContext(actor, "read_description");
    const second = await getRequestEventContext(actor, "read_description");

    expect(first?.id).toBe("event-a");
    expect(second?.id).toBe("event-b");
    expect(mockResolveEventContextSelection).toHaveBeenCalledTimes(2);
  });
});
