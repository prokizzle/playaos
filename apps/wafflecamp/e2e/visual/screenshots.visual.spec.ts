import { expect, test } from "@playwright/test";

/**
 * Visual-regression snapshots for the PLA-1191 look/feel contract.
 *
 * Opt-in (see `playwright.config.ts`): these need a seeded local Supabase and
 * committed baselines. Generate or refresh them with:
 *
 *   VISUAL_TESTS=1 npx playwright test --project=visual --update-snapshots
 *
 * Then review the images — Nick's dogfood is the actual look/feel gate.
 *
 * Determinism: Playwright disables animations and hides the caret by default.
 * `<time>` elements and anything marked `data-visual-mask` are masked, and a
 * 2% pixel tolerance absorbs small live-data drift. Mark additional
 * nondeterministic regions (counters, avatars) with `data-visual-mask` and
 * tune `maxDiffPixelRatio` per route if a page is legitimately noisy.
 */

const AUTH_ROUTES = [
  { name: "member-dashboard", path: "/member/dashboard" },
  { name: "member-directory", path: "/member/directory" },
  { name: "member-pay-dues", path: "/member/pay-dues" },
  { name: "admin-members", path: "/admin/members" },
  { name: "admin-applications", path: "/admin/applications" },
] as const;

for (const route of AUTH_ROUTES) {
  test(`visual: ${route.name}`, async ({ page }) => {
    await page.goto(route.path, { waitUntil: "networkidle" });
    await expect(page).toHaveScreenshot(`${route.name}.png`, {
      fullPage: true,
      animations: "disabled",
      mask: [page.locator("[data-visual-mask]"), page.locator("time")],
      maxDiffPixelRatio: 0.02,
    });
  });
}

test.describe("public routes", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("visual: apply", async ({ page }) => {
    await page.goto("/apply", { waitUntil: "networkidle" });
    await expect(page).toHaveScreenshot("apply.png", {
      fullPage: true,
      animations: "disabled",
      mask: [page.locator("[data-visual-mask]"), page.locator("time")],
      maxDiffPixelRatio: 0.02,
    });
  });
});
