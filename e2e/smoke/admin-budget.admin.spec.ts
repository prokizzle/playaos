/**
 * Admin Budget page smoke + structural assertions for the kit migration.
 *
 * Pinned during PLA-446 (PLA-428 Phase 2.1) — `budget-item-form.tsx` is
 * the third portal form rebuilt to consume only `@playaos/ui-kit` primitives.
 * Mirrors the inventory smoke spec (PR #165) — same playbook, same assertions.
 *
 * Heading + label assertions are scoped to <main> so admin chrome
 * (sidebar/header) can't accidentally satisfy them.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Admin Budget — kit-migrated form @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("page loads with the collapsed `+ Add Budget Item` Button visible", async ({ page }) => {
    await page.goto("/admin/budget");
    const addBtn = page.getByRole("button", { name: /\+ add budget item/i });
    await expect(addBtn).toBeVisible();
    // Kit Button defaults to type="button" so a forgotten prop can't accidentally submit.
    await expect(addBtn).toHaveAttribute("type", "button");
  });

  test("expanding the form reveals a Card with all Field-wrapped inputs", async ({ page }) => {
    await page.goto("/admin/budget");
    await page.getByRole("button", { name: /\+ add budget item/i }).click();

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 2, name: /^add budget item$/i })).toBeVisible();

    // Field primitive renders <label htmlFor> + child input. getByLabel proves
    // the wiring (Field's required `htmlFor` prop matches the Input/Select/Textarea id).
    await expect(main.getByLabel(/^category \*$/i)).toBeVisible();
    await expect(main.getByLabel(/^description \*$/i)).toBeVisible();
    await expect(main.getByLabel(/^estimated amount \*$/i)).toBeVisible();
    await expect(main.getByLabel(/^actual amount$/i)).toBeVisible();
    await expect(main.getByLabel(/^linked vendor$/i)).toBeVisible();
    // Notes is a Textarea wired through Field — same getByLabel works.
    await expect(main.getByLabel(/^notes$/i)).toBeVisible();
  });

  test("submit Button has type=submit, Cancel has type=button", async ({ page }) => {
    await page.goto("/admin/budget");
    await page.getByRole("button", { name: /\+ add budget item/i }).click();

    const main = page.getByRole("main");
    const submitBtn = main.getByRole("button", { name: /^add item$/i });
    await expect(submitBtn).toHaveAttribute("type", "submit");

    const cancelBtn = main.getByRole("button", { name: /^cancel$/i });
    await expect(cancelBtn).toHaveAttribute("type", "button");
  });
});
