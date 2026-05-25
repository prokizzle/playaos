import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("Playwright E2E auth wiring", () => {
  it("uses Supabase auth setup instead of Clerk testing helpers", () => {
    const config = readFileSync(resolve(process.cwd(), "playwright.config.ts"), "utf8");
    const setup = readFileSync(resolve(process.cwd(), "e2e/supabase-auth.setup.ts"), "utf8");
    const ownerSpec = readFileSync(resolve(process.cwd(), "e2e/login.owner.spec.ts"), "utf8");
    const adminSpec = readFileSync(resolve(process.cwd(), "e2e/login.admin.spec.ts"), "utf8");
    const memberSpec = readFileSync(resolve(process.cwd(), "e2e/login.member.spec.ts"), "utf8");
    const combined = [config, setup, ownerSpec, adminSpec, memberSpec].join("\n");

    expect(combined).not.toContain("@clerk/testing");
    expect(combined).not.toContain("clerk-auth.setup");
    expect(combined).not.toContain(".clerk/");
    expect(combined).toContain("supabase-setup");
    expect(combined).toContain(".supabase/");
  });
});
