import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("E2E Supabase seed script", () => {
  it("does not depend on Clerk Backend or write legacy Clerk identity columns", () => {
    const source = readFileSync(resolve(process.cwd(), "e2e/scripts/seed-supabase-users.ts"), "utf8");

    expect(source).not.toContain("@clerk/backend");
    expect(source).not.toContain("clerk_user_id");
    expect(source).not.toContain("owner_clerk_user_id");
    expect(source).toContain("supabase_user_id");
    expect(source).toContain("owner_supabase_user_id");
  });

  it("keeps Playwright auth setup aligned with Supabase seed output", () => {
    const config = readFileSync(resolve(process.cwd(), "playwright.config.ts"), "utf8");

    expect(config).toContain("supabase-auth\\.setup\\.ts");
    expect(config).toContain("e2e/.supabase/owner.json");
    expect(config).not.toContain("clerk-auth.setup.ts");
    expect(config).not.toContain("e2e/.clerk/owner.json");
  });
});
