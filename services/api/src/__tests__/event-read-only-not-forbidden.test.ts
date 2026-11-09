import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.33 — an archived event answers 403 `EVENT_READ_ONLY` (ADR-132), with
 * `details.eventId` when the route knows it. The error handler maps the domain
 * `EventReadOnlyError` itself, so a route must let it through or throw the API
 * `EventReadOnlyError`. Re-wrapping it, or a `read_only` result code, as a plain
 * `ForbiddenError` drops the wire code back to `FORBIDDEN`.
 *
 * Textual: it flags one statement (up to the next `;`) that names `EventReadOnlyError`
 * or `"read_only"` and then constructs a `ForbiddenError`.
 */

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROUTES = join(SRC, "routes");
const REMAP = /(EventReadOnlyError|["']read_only["'])[^;]*?new\s+ForbiddenError\b/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function remaps(text: string): string[] {
  return [...text.matchAll(REMAP)].map((match) => match[0]);
}

describe("archived-event refusals keep EVENT_READ_ONLY (playa-0i3qp.11.2.33)", () => {
  it("catches the patterns it guards against", () => {
    expect(remaps("if (err instanceof EventReadOnlyError) throw new ForbiddenError(err.message);")).toHaveLength(1);
    expect(remaps('if (code === "forbidden" || code === "read_only") throw new ForbiddenError(error);')).toHaveLength(
      1,
    );
    expect(remaps('if (code === "read_only") throw new EventReadOnlyError(error, eventId);')).toHaveLength(0);
  });

  it("no route converts an archived-event refusal to ForbiddenError", () => {
    const offenders = sourceFiles(ROUTES).flatMap((path) =>
      remaps(readFileSync(path, "utf8")).map((hit) => `${relative(SRC, path)}: ${hit}`),
    );
    expect(offenders).toEqual([]);
  });
});
