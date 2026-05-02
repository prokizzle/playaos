/**
 * Admin Meetings page smoke + structural assertions for the kit migration.
 *
 * Pinned during PLA-448 (PLA-428 Phase 2.3). Meeting form is the fourth
 * portal form rebuilt to consume `@playaos/ui-kit` primitives. Different
 * shape from the others — always-expanded (no collapse CTA), inline `<h3>`
 * heading (no Card title band), and a dynamic `dateOptions` sub-list.
 *
 * Heading + label assertions are scoped to <main> so admin chrome can't
 * accidentally satisfy them.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Admin Meetings — kit-migrated form @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("page loads with the always-expanded Create Meeting card visible", async ({ page }) => {
    await page.goto("/admin/meetings");
    const main = page.getByRole("main");
    // h3 is rendered inline (not as Card's `title` band) for visual parity.
    await expect(main.getByRole("heading", { level: 3, name: /^create meeting$/i })).toBeVisible();
  });

  test("form fields render via kit primitives with proper label wiring", async ({ page }) => {
    await page.goto("/admin/meetings");
    const main = page.getByRole("main");

    await expect(main.getByLabel(/^title$/i)).toBeVisible();
    await expect(main.getByLabel(/^description$/i)).toBeVisible();
    await expect(main.getByLabel(/^target group$/i)).toBeVisible();
    await expect(main.getByLabel(/^mandatory meeting$/i)).toBeVisible();
    // Mandatory checkbox's description should be visible.
    await expect(main.getByText(/persistent banner until they rsvp/i)).toBeVisible();
  });

  test("dynamic Date Options sub-list adds/removes rows", async ({ page }) => {
    await page.goto("/admin/meetings");
    const main = page.getByRole("main");

    await expect(main.getByLabel(/^option 1 start time$/i)).toBeVisible();
    await expect(main.getByLabel(/^option 2 start time$/i)).toHaveCount(0);

    await main.getByRole("button", { name: /^add option$/i }).click();
    await expect(main.getByLabel(/^option 2 start time$/i)).toBeVisible();

    await main.getByRole("button", { name: /^remove option 1$/i }).click();
    // After removing the first row, only one remains — no Remove button.
    await expect(main.getByRole("button", { name: /^remove option/i })).toHaveCount(0);
  });

  test("Create Meeting submit Button has type=submit", async ({ page }) => {
    await page.goto("/admin/meetings");
    const main = page.getByRole("main");
    const submitBtn = main.getByRole("button", { name: /^create meeting$/i });
    await expect(submitBtn).toHaveAttribute("type", "submit");
  });
});
