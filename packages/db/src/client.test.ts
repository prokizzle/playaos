import { afterEach, describe, expect, it, vi } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const clientSource = readFileSync(resolve(import.meta.dirname, "client.ts"), "utf8");
const rlsSource = readFileSync(resolve(import.meta.dirname, "rls.ts"), "utf8");

/** Options object from the first `postgres(connectionString, { ... })` call. */
function postgresOptions(source: string): string {
  const match = /postgres\(\s*connectionString\s*,\s*\{([^}]*)\}/.exec(source);
  expect(match, "expected a postgres(connectionString, { ... }) call").toBeTruthy();
  return match?.[1] ?? "";
}

describe("PLA-1037 postgres.js connection pool sizing", () => {
  it("caps dbAdmin client pool at 3 connections with 20s idle and stall timeouts", () => {
    const options = postgresOptions(clientSource);
    expect(options).toMatch(/prepare:\s*false/);
    expect(options).toMatch(/max:\s*3(?!\d)/);
    expect(options).toMatch(/idle_timeout:\s*20(?!\d)/);
    expect(options).toMatch(/stall_timeout:\s*20(?!\d)/);
  });

  it("applies the same pool sizing to the RLS client factory", () => {
    const options = postgresOptions(rlsSource);
    expect(options).toMatch(/prepare:\s*false/);
    expect(options).toMatch(/max:\s*3(?!\d)/);
    expect(options).toMatch(/idle_timeout:\s*20(?!\d)/);
    expect(options).toMatch(/stall_timeout:\s*20(?!\d)/);
  });
});

describe("packages/db lazy dbAdmin client", () => {
  const hadDb = process.env.DATABASE_URL;
  const hadPg = process.env.POSTGRES_URL;

  afterEach(() => {
    if (hadDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = hadDb;
    if (hadPg === undefined) delete process.env.POSTGRES_URL;
    else process.env.POSTGRES_URL = hadPg;
    vi.resetModules();
  });

  it("throws when neither DATABASE_URL nor POSTGRES_URL is set on first access", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    vi.resetModules();
    const { dbAdmin } = await import("./client");
    expect(() => dbAdmin.query).toThrow("DATABASE_URL or POSTGRES_URL must be set");
  });

  it("falls back to POSTGRES_URL when DATABASE_URL is unset (no throw)", async () => {
    delete process.env.DATABASE_URL;
    process.env.POSTGRES_URL = "postgres://user:pass@localhost:5432/db";
    vi.resetModules();
    const { dbAdmin } = await import("./client");
    // Connecting lazily with a valid (if unreachable) URL must NOT throw the
    // "must be set" guard — the fallback supplied a connection string.
    expect(() => dbAdmin.query).not.toThrow();
  });
});
