import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.33 — the member bike-rental cancel refuses an archived event's rentals (ADR-132)
 * inside its transaction. That only holds if every cancel goes through `cancelMemberBikeRental`.
 *
 * This guard pins the caller set, keeps the old unguarded `packages/db` export from coming back,
 * and checks the writer runs its archived-event check before the UPDATE.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const SCANNED = ["apps/portal/src", "services/api/src", "packages"];
const CALL = "cancelMemberBikeRental(";

/** Files that may call the guarded cancel. */
const EXPECTED_CALLERS = ["apps/portal/src/app/api/member/bikes/[id]/route.ts", "services/api/src/routes/v1/bikes.ts"];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === "dist" || name === ".next") return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const files = SCANNED.flatMap((dir) => sourceFiles(join(REPO_ROOT, dir))).map((path) => ({
  file: relative(REPO_ROOT, path),
  text: readFileSync(path, "utf8"),
}));

describe("member bike-rental cancel callers (playa-0i3qp.11.2.33)", () => {
  it("is called only from the reviewed member surfaces", () => {
    const callers = files
      .filter(({ file, text }) => text.includes(CALL) && !file.endsWith("bikes/cancel-rental.ts"))
      .map(({ file }) => file)
      .sort();
    expect(callers).toEqual([...EXPECTED_CALLERS].sort());
  });

  it("leaves no unguarded cancelBikeRental export in packages/db", () => {
    const offenders = files
      .filter(
        ({ file, text }) =>
          file.startsWith("packages/db/") && /export\s+(async\s+)?function\s+cancelBikeRental\b/.test(text),
      )
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("checks the rental's event before it writes", () => {
    const writer = files.find(({ file }) => file === "packages/portal-data/src/bikes/cancel-rental.ts");
    expect(writer).toBeDefined();
    const text = writer?.text ?? "";
    const guard = text.indexOf("assertEventWritable(tx");
    const write = text.indexOf(".update(bikeRentals)");
    expect(guard).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(guard);
  });
});
