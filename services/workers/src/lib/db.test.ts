import { afterEach, describe, expect, it, vi } from "vitest";

const drizzleMock = vi.hoisted(() => vi.fn(() => ({ kind: "db" })));
const postgresMock = vi.hoisted(() => vi.fn(() => ({ kind: "postgres" })));

vi.mock("drizzle-orm/postgres-js", () => ({
  drizzle: drizzleMock,
}));

vi.mock("postgres", () => ({
  default: postgresMock,
}));

describe("workers getDb", () => {
  const hadDatabaseUrl = process.env.DATABASE_URL;
  const hadPostgresUrl = process.env.POSTGRES_URL;

  afterEach(() => {
    if (hadDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = hadDatabaseUrl;

    if (hadPostgresUrl === undefined) delete process.env.POSTGRES_URL;
    else process.env.POSTGRES_URL = hadPostgresUrl;

    postgresMock.mockClear();
    drizzleMock.mockClear();
    vi.resetModules();
  });

  it("throws when neither database connection env var is set", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;

    const { getDb } = await import("./db");

    expect(() => getDb()).toThrow("DATABASE_URL or POSTGRES_URL environment variable is required");
    expect(postgresMock).not.toHaveBeenCalled();
  });

  it("uses DATABASE_URL when it is present", async () => {
    process.env.DATABASE_URL = "postgres://database-url";
    process.env.POSTGRES_URL = "postgres://postgres-url";

    const { getDb } = await import("./db");

    expect(getDb()).toEqual({ kind: "db" });
    expect(postgresMock).toHaveBeenCalledWith("postgres://database-url", { prepare: false });
    expect(drizzleMock).toHaveBeenCalledOnce();
  });

  it("falls back to POSTGRES_URL when DATABASE_URL is absent", async () => {
    delete process.env.DATABASE_URL;
    process.env.POSTGRES_URL = "postgres://postgres-url";

    const { getDb } = await import("./db");

    expect(getDb()).toEqual({ kind: "db" });
    expect(postgresMock).toHaveBeenCalledWith("postgres://postgres-url", { prepare: false });
    expect(drizzleMock).toHaveBeenCalledOnce();
  });
});
