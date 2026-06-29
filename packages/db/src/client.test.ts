import { afterEach, describe, expect, it, vi } from "vitest";

describe("packages/db lazy db client", () => {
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
    const { db } = await import("./client");
    expect(() => db.query).toThrow("DATABASE_URL or POSTGRES_URL must be set");
  });

  it("falls back to POSTGRES_URL when DATABASE_URL is unset (no throw)", async () => {
    delete process.env.DATABASE_URL;
    process.env.POSTGRES_URL = "postgres://user:pass@localhost:5432/db";
    vi.resetModules();
    const { db } = await import("./client");
    // Connecting lazily with a valid (if unreachable) URL must NOT throw the
    // "must be set" guard — the fallback supplied a connection string.
    expect(() => db.query).not.toThrow();
  });
});
