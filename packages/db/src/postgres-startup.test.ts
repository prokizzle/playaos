// @vitest-environment node

import { describe, expect, it } from "vitest";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const fixture = new URL("./postgres-startup.fixture.ts", import.meta.url);

interface Result {
  outcomes: Array<string | string[]>;
  recovery: string[];
  unhandled: string[];
  connections: number;
  catalogQueries: number;
}

describe.each(["esm", "cjs"])("postgres startup type discovery (%s)", (format) => {
  async function reproduce(mode: string): Promise<Result> {
    const { stdout } = await run(process.execPath, [fixture.pathname, format, mode], { timeout: 8000 });
    return JSON.parse(stdout) as Result;
  }

  it.each(["query", "reserve", "queued"])(
    "contains a startup timeout for %s and recovers array parsing",
    async (mode) => {
      const result = await reproduce(mode);
      expect(result.outcomes[0]).toBe("57014");
      expect(result.unhandled).toEqual([]);
      expect(result.connections).toBe(2);
      expect(result.catalogQueries).toBe(2);
      expect(result.recovery).toEqual(["alpha", "beta,gamma"]);
      if (mode === "queued") expect(result.outcomes[1]).toEqual(["alpha", "beta,gamma"]);
    },
  );

  it("retains successful startup and array decoding without reconnecting", async () => {
    const result = await reproduce("success");
    expect(result.outcomes).toEqual([["alpha", "beta,gamma"]]);
    expect(result.recovery).toEqual(["alpha", "beta,gamma"]);
    expect(result.unhandled).toEqual([]);
    expect(result.connections).toBe(1);
    expect(result.catalogQueries).toBe(1);
  });
});
