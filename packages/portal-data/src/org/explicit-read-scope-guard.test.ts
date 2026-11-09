import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.4.8 (ADR-132): gate readiness, onboarding progress and waiver placeholders take
 * the caller's resolved scope. None of them may fall back to the active camp year or the server
 * clock, which picked another event's year whenever two events shared one or the clock had moved on.
 */
const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

const SCOPED_READERS = ["gates/server.ts", "gates/bulk.ts", "onboarding/progress.ts", "waivers/vars.ts"];

const FORBIDDEN = [/\bgetActiveYear\b/, /\bgetActiveCampYear\b/, /\bgetFullYear\b/, /new Date\(\)/];

describe("explicit read scope guard (playa-0i3qp.11.4.8)", () => {
  it.each(SCOPED_READERS)("%s reads no active year and no clock", (file) => {
    const source = readFileSync(join(SRC, file), "utf8");
    const hits = FORBIDDEN.filter((pattern) => pattern.test(source)).map(String);
    expect(hits).toEqual([]);
  });
});
