import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { markerQuery } = vi.hoisted(() => ({ markerQuery: vi.fn() }));
vi.mock("./client", () => ({
  dbAdmin: { select: () => ({ from: () => ({ where: () => ({ limit: markerQuery }) }) }) },
}));
vi.mock("./schema/schema", () => ({
  demoEnvironmentMarkers: { projectRef: "project_ref", environmentName: "environment_name" },
}));
vi.mock("drizzle-orm", () => ({ and: (...parts: unknown[]) => parts, eq: (...parts: unknown[]) => parts }));

import { assertDemoEnvironment, configuredSupabaseProjectRef } from "./demo-environment";

const ORIGINAL_ENV = {
  databaseUrl: process.env.DATABASE_URL,
  nextPublicSupabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  demoProjectRef: process.env.PLAYAOS_DEMO_PROJECT_REF,
};

beforeEach(() => {
  markerQuery.mockClear();
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo-project.supabase.co";
  process.env.PLAYAOS_DEMO_PROJECT_REF = "demo-project";
  process.env.DATABASE_URL =
    "postgresql://postgres.demo-project:secret@aws-1-us-east-1.pooler.supabase.com:5432/postgres";
  markerQuery.mockResolvedValue([{ projectRef: "demo-project" }]);
});

afterEach(() => {
  if (ORIGINAL_ENV.databaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = ORIGINAL_ENV.databaseUrl;
  if (ORIGINAL_ENV.nextPublicSupabaseUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = ORIGINAL_ENV.nextPublicSupabaseUrl;
  if (ORIGINAL_ENV.demoProjectRef === undefined) delete process.env.PLAYAOS_DEMO_PROJECT_REF;
  else process.env.PLAYAOS_DEMO_PROJECT_REF = ORIGINAL_ENV.demoProjectRef;
});

describe("demo environment guard", () => {
  it("accepts only an explicitly allowed, database-marked non-production project", async () => {
    await expect(assertDemoEnvironment()).resolves.toBe("demo-project");
  });

  it("rejects production even if its marker and allowlist are misconfigured", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://exampleprojectrefaaa.supabase.co";
    process.env.PLAYAOS_DEMO_PROJECT_REF = "exampleprojectrefaaa";
    process.env.DATABASE_URL =
      "postgresql://postgres.exampleprojectrefaaa:secret@aws-1-us-east-1.pooler.supabase.com:5432/postgres";

    await expect(assertDemoEnvironment()).rejects.toThrow("refuse to run against the production");
    expect(markerQuery).not.toHaveBeenCalled();
  });

  it("rejects a database target that differs from the public Supabase project", async () => {
    process.env.DATABASE_URL =
      "postgresql://postgres.other-project:secret@aws-1-us-east-1.pooler.supabase.com:5432/postgres";

    await expect(assertDemoEnvironment()).rejects.toThrow("must identify the same demo project");
    expect(markerQuery).not.toHaveBeenCalled();
  });

  it("requires the environment allowlist to match the configured Supabase project", async () => {
    process.env.PLAYAOS_DEMO_PROJECT_REF = "another-project";

    await expect(assertDemoEnvironment()).rejects.toThrow("must exactly match");
    expect(markerQuery).not.toHaveBeenCalled();
  });

  it("requires an operator-created sales-demo marker", async () => {
    markerQuery.mockResolvedValue([]);

    await expect(assertDemoEnvironment()).rejects.toThrow("is not marked as the sales demo environment");
  });

  it("parses the project ref from Supabase hosted URLs", () => {
    expect(configuredSupabaseProjectRef()).toBe("demo-project");
  });
});
