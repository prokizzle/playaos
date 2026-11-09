import { describe, expect, it } from "vitest";

import { PORTAL_DATA_BUNDLED, PORTAL_DATA_EXTERNAL } from "./portal-data-bundled";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.51: the npm stdio CLI has no @playa-os/portal-data install, so every portal-data
 * module an MCP tool imports at runtime must be bundled. These pins read the source, so a new lazy
 * import fails here instead of on a user's machine, where it surfaces only when the tool is called.
 */

const SRC = dirname(fileURLToPath(import.meta.url));
const PORTAL_DATA_SRC = resolve(SRC, "../../portal-data/src");
const PORTAL_DATA = "@playa-os/portal-data";

/** Module specifiers a bundled module must never reach: they drag the logger, email or queue in. */
const FORBIDDEN = [
  /^@playa-os\/portal-infra$/,
  /^@playa-os\/portal-infra\/errors$/,
  /^@playa-os\/portal-infra\/errors\/logger$/,
  /^@playa-os\/queue(\/|$)/,
  /^@?react-email(\/|$)/,
  /^@react-email\//,
  /^resend$/,
];

/** Drop block comments and whole-line `//` comments, so prose that names a module is not an import. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/** Runtime module specifiers: static imports and re-exports (not `import type`), and `import()`. */
function runtimeSpecifiers(source: string): string[] {
  const code = stripComments(source);
  const found: string[] = [];
  for (const match of code.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s+["']([^"']+)["']/gm)) {
    found.push(match[1] ?? "");
  }
  for (const match of code.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) found.push(match[1] ?? "");
  // `typeof import("…")` is a type position and loads nothing.
  for (const match of code.matchAll(/(?<!typeof\s*)\bimport\(\s*["']([^"']+)["']\s*\)/g)) {
    found.push(match[1] ?? "");
  }
  return found;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__fixtures__" ? [] : sourceFiles(path);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

/** The portal-data subpath of a specifier, `""` for the bare package, or null if it is not portal-data. */
function portalDataPath(specifier: string): string | null {
  if (specifier === PORTAL_DATA) return "";
  return specifier.startsWith(`${PORTAL_DATA}/`) ? specifier.slice(PORTAL_DATA.length + 1) : null;
}

function resolveModule(base: string): string | null {
  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

interface ClosureProblem {
  file: string;
  specifier: string;
  problem: string;
}

/** Walk a bundled module's relative imports and report what would break or bloat the CLI bundle. */
function closureProblems(entryPath: string): ClosureProblem[] {
  const problems: ClosureProblem[] = [];
  const seen = new Set<string>();
  const queue = [entryPath];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const where = relative(PORTAL_DATA_SRC, file);
    for (const specifier of runtimeSpecifiers(readFileSync(file, "utf8"))) {
      if (FORBIDDEN.some((pattern) => pattern.test(specifier))) {
        problems.push({ file: where, specifier, problem: "reaches the logger, email or the queue" });
        continue;
      }
      const subpath = portalDataPath(specifier);
      if (subpath !== null && !PORTAL_DATA_BUNDLED.includes(subpath)) {
        // A package specifier stays external unless it is listed, so the CLI could not resolve it.
        problems.push({ file: where, specifier, problem: "imports a portal-data module that is not bundled" });
        continue;
      }
      if (!specifier.startsWith(".")) continue;
      const next = resolveModule(resolve(dirname(file), specifier));
      if (next) queue.push(next);
    }
  }
  return problems;
}

const files = sourceFiles(SRC).map((path) => ({
  path: relative(SRC, path),
  source: readFileSync(path, "utf8"),
}));

/** Each runtime portal-data import in the MCP source, with the file that makes it. */
const portalDataImports = files.flatMap(({ path, source }) =>
  runtimeSpecifiers(source)
    .map((specifier) => portalDataPath(specifier))
    .filter((subpath): subpath is string => subpath !== null)
    .map((subpath) => ({ file: path, subpath })),
);

describe("portal-data modules in the MCP package (playa-0i3qp.11.2.51)", () => {
  it("finds the tools' portal-data imports, so the checks below are not vacuous", () => {
    expect(portalDataImports.map((entry) => entry.subpath)).toEqual(
      expect.arrayContaining(["shifts/signup-guards", "queries/member-groups-admin", "applications/transition"]),
    );
  });

  it("bundles or deliberately leaves external every portal-data module a tool imports", () => {
    const unlisted = portalDataImports.filter(
      ({ subpath }) => !PORTAL_DATA_BUNDLED.includes(subpath) && !(subpath in PORTAL_DATA_EXTERNAL),
    );

    expect(unlisted).toEqual([]);
  });

  it("imports an external module only from the files its entry names", () => {
    const strays = portalDataImports.filter(({ file, subpath }) => {
      const external = PORTAL_DATA_EXTERNAL[subpath];
      return external !== undefined && !external.importedFrom.includes(file);
    });

    expect(strays).toEqual([]);
  });

  it("lists no module as both bundled and external", () => {
    expect(PORTAL_DATA_BUNDLED.filter((path) => path in PORTAL_DATA_EXTERNAL)).toEqual([]);
  });

  it.each(PORTAL_DATA_BUNDLED)("%s exists and reaches nothing that breaks or bloats the CLI bundle", (path) => {
    const entry = resolveModule(join(PORTAL_DATA_SRC, path));

    expect(entry, `portal-data/src/${path}`).not.toBeNull();
    expect(closureProblems(entry as string)).toEqual([]);
  });

  it("never registers the hosted-only camp tools from the package, so their external import stays unreachable", () => {
    // registerCampWriteTools (playaos_approve_member, the only applications/transition caller) and
    // registerCampAdminTools are registered by the hosted MCP alone. A call here would put them on
    // the stdio CLI's createServer path.
    const calls = files.flatMap(({ path, source }) =>
      [...stripComments(source).matchAll(/^(?!export function).*\b(registerCamp(?:Write|Admin|Read)Tools)\(/gm)].map(
        (match) => ({ file: path, call: match[1] }),
      ),
    );

    expect(calls).toEqual([]);
  });
});
