import { describe, expect, test } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("dev database seed auth identities", () => {
  test("seeds Supabase auth IDs without restoring legacy Clerk identity values", () => {
    const source = readFileSync(resolve(process.cwd(), "src/lib/drizzle/seed.ts"), "utf8");

    expect(source).toContain("authUsers");
    expect(source).toContain("ownerSupabaseUserId");
    expect(source).toContain("supabaseUserId");
    expect(source).not.toContain('clerkOrgId: "');
    expect(source).not.toContain('ownerClerkUserId: "');
    expect(source).not.toContain("const clerkUserId");
    expect(source).not.toContain("user_seed_");
    expect(source).not.toContain("org_seed_");
  });
});
