import { describe, expect, test } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("dev database seed auth identities", () => {
  const seedPath = resolve(process.cwd(), "src/lib/drizzle/seed.ts");

  test.skipIf(!existsSync(seedPath))("seeds Supabase auth IDs without restoring legacy Clerk identity values", () => {
    const source = readFileSync(seedPath, "utf8");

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
