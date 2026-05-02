/**
 * Admin Inventory page smoke + structural assertions for the kit migration.
 *
 * Pinned during PLA-431 (PLA-428 Phase 1) — `inventory-item-form.tsx` is
 * the second portal component rebuilt to consume only `@playaos/ui-kit`
 * primitives. The assertions exercise the migrated structure end-to-end:
 *
 * - The `+ Add Item` Button renders via the kit (defaults `type="button"`,
 *   no accidental form submit).
 * - Clicking it expands into a Card with `Add Inventory Item` heading.
 * - Every Field's label↔input wiring resolves via getByLabel.
 * - The Submit Button has type="submit" and the kit's loading-state shape
 *   (i.e., enabled by default, would become aria-busy on submit).
 *
 * Heading assertions are scoped to <main> because the admin sidebar also
 * renders headings.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Admin Inventory — kit-migrated form @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("page loads with the collapsed `+ Add Item` Button visible", async ({ page }) => {
    await page.goto("/admin/inventory");
    // Default-collapsed CTA. Kit Button defaults to `type="button"` so a
    // forgotten prop can't accidentally submit a form.
    const addBtn = page.getByRole("button", { name: /\+ add item/i });
    await expect(addBtn).toBeVisible();
    await expect(addBtn).toHaveAttribute("type", "button");
  });

  test("expanding the form reveals a Card with all Field-wrapped inputs", async ({ page }) => {
    await page.goto("/admin/inventory");

    await page.getByRole("button", { name: /\+ add item/i }).click();

    // Card primitive renders an <h2> via its `title` prop in the header band.
    // Scoped to <main> so the assertion can't accidentally match a sidebar
    // heading if one ever grows the same text — matches the file-level doc.
    await expect(
      page.getByRole("main").getByRole("heading", { level: 2, name: /^add inventory item$/i }),
    ).toBeVisible();

    // Field primitive renders <label htmlFor> + child input. getByLabel proves
    // the wiring (Field's required `htmlFor` prop matches the Input id).
    await expect(page.getByLabel(/^item name \*$/i)).toBeVisible();
    await expect(page.getByLabel(/^category \*$/i)).toBeVisible();
    await expect(page.getByLabel(/^location \*$/i)).toBeVisible();
    await expect(page.getByLabel(/^qty on hand$/i)).toBeVisible();
    await expect(page.getByLabel(/^qty needed$/i)).toBeVisible();
    await expect(page.getByLabel(/^unit cost \(\$\)$/i)).toBeVisible();
    await expect(page.getByLabel(/^purchase url$/i)).toBeVisible();
    await expect(page.getByLabel(/^description$/i)).toBeVisible();
    // Field accepts any ReactNode children including a <textarea> — validate
    // the wiring works even without an Input child.
    await expect(page.getByLabel(/^notes$/i)).toBeVisible();
  });

  test("submit Button renders with type=submit; cancel uses variant=ghost", async ({ page }) => {
    // Static-structure assertion only — this spec doesn't trigger a real
    // submit, so loading/aria-busy is not exercised end-to-end here. The
    // loading↔aria-busy coupling is pinned in the kit unit test
    // (packages/ui/src/Button.test.tsx). Real submit-flow coverage for
    // this form is deferred to a Phase 1 follow-up integration test.
    await page.goto("/admin/inventory");
    await page.getByRole("button", { name: /\+ add item/i }).click();

    const submitBtn = page.getByRole("button", { name: /^add item$/i });
    await expect(submitBtn).toBeVisible();
    await expect(submitBtn).toBeEnabled();
    await expect(submitBtn).toHaveAttribute("type", "submit");

    // Cancel button uses variant="ghost" — still rendered as <button>.
    const cancelBtn = page.getByRole("button", { name: /^cancel$/i });
    await expect(cancelBtn).toBeVisible();
    await expect(cancelBtn).toHaveAttribute("type", "button");
  });
});
