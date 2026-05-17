// TODO(PLA-571 follow-up): Add a branded-camp render spec once the e2e
// fixture infrastructure seeds a test camp row (with auth_logo_url,
// auth_show_powered_by, etc.). The current specs only cover route-shape
// invariants that don't require fixture seeding.

import { expect, test } from "@playwright/test";

// These specs assume Playwright base URL is set to auth.playaos.app (or
// localhost preview). The fixtures need a seeded test camp; pre-existing
// E2E spec patterns in the repo handle that — for now we hit the routes
// directly and assert structural invariants that don't require a real
// camp row.

test.describe("auth.playaos.app /c/{slug}/login", () => {
  test("404s on unknown slug", async ({ page }) => {
    const res = await page.goto("/c/does-not-exist-zzz/login");
    expect(res?.status()).toBe(404);
  });
});

test.describe("auth.playaos.app /login (neutral)", () => {
  test("renders the neutral PlayaOS surface without 404", async ({ page }) => {
    const res = await page.goto("/login");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: /sign in to playaos/i })).toBeVisible();
  });
});

test.describe("auth.playaos.app /", () => {
  test("renders the neutral landing without 404", async ({ page }) => {
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
  });
});
