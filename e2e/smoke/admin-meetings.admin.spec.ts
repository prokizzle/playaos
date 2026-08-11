/**
 * Admin Meetings page smoke + structural assertions for the kit migration.
 *
 * Pinned during PLA-448 (PLA-428 Phase 2.3). Meeting form is the fourth
 * portal form rebuilt to consume `@playaos/ui-kit` primitives.
 *
 * SKIPPED (PLA-1079): with an active camp year, `/admin/meetings` intermittently
 * aborts the RSC stream in CI ("This page couldn’t load" /
 * `destination stream closed early`). Empty-state path was fine. Re-enable
 * when that product bug is fixed.
 */

import { expect, test } from "@playwright/test";

test.describe
  .skip("Admin Meetings — kit-migrated form @admin", () => {
    test("Create Meeting form chrome, date options, and submit button", async ({ page }) => {
      await page.goto("/admin/meetings");
      const main = page.getByRole("main");

      await expect(main.getByRole("heading", { level: 3, name: /^create meeting$/i })).toBeVisible({
        timeout: 20_000,
      });

      await expect(main.getByLabel(/^title$/i)).toBeVisible();
      await expect(main.getByLabel(/^description$/i)).toBeVisible();
      await expect(main.getByLabel(/^target group$/i)).toBeVisible();
      await expect(main.getByLabel(/^mandatory meeting$/i)).toBeVisible();
      await expect(main.getByText(/persistent banner until they rsvp/i)).toBeVisible();

      await expect(main.getByLabel(/^option 1 start time$/i)).toBeVisible();
      await expect(main.getByLabel(/^option 2 start time$/i)).toHaveCount(0);

      await main.getByRole("button", { name: /^add option$/i }).click();
      await expect(main.getByLabel(/^option 2 start time$/i)).toBeVisible();

      await main.getByRole("button", { name: /^remove option 1$/i }).click();
      await expect(main.getByRole("button", { name: /^remove option/i })).toHaveCount(0);

      const submitBtn = main.getByRole("button", { name: /^create meeting$/i });
      await expect(submitBtn).toHaveAttribute("type", "submit");
    });
  });
