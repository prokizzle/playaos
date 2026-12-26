// The org API key acts for the whole camp, so it must never reach browser code.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..");
const SKIP = new Set(["node_modules", ".next", "test"]);

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : sources(full);
    return /\.(?:ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const files = sources(ROOT).map((file) => ({ file: path.relative(ROOT, file), text: readFileSync(file, "utf8") }));

describe("org API key boundary", () => {
  it("is read only by lib/config.ts", () => {
    const readers = files.filter(({ text }) => text.includes("PLAYAOS_API_KEY")).map(({ file }) => file);
    expect(readers).toEqual(["lib/config.ts"]);
  });

  it("is used only through server-only modules", () => {
    for (const file of ["lib/playaos.ts", "lib/camp.ts", "lib/member.ts", "lib/app-api.ts"]) {
      expect(files.find((entry) => entry.file === file)?.text, file).toMatch(/^import "server-only";$/m);
    }
  });

  it("is never imported into a client component", () => {
    const clientFiles = files.filter(({ text }) => /^["']use client["'];?$/m.test(text));
    expect(clientFiles.length).toBeGreaterThan(0);
    for (const { file, text } of clientFiles) {
      expect(text, file).not.toMatch(/@\/lib\/(?:playaos|camp|member|app-api|config)\b/);
    }
  });
});
