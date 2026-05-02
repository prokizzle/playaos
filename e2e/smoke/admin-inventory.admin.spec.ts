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

  test("submit Button renders with type=submit and Cancel renders with type=button", async ({ page }) => {
    // Static-structure assertion only — this spec doesn't submit, so the
    // loading↔aria-busy and ghost-variant styling are not exercised here.
    // Both are pinned at the unit-test level instead:
    //   - Error/clear flow + structural rendering: `inventory-item-form.test.tsx`
    //   - Loading↔aria-busy coupling: `packages/ui/src/Button.test.tsx`
    //   - variant=ghost → btn-ghost class: `packages/ui/src/Button.test.tsx`
    //     (kit-level — that's where the variant-class assertion belongs).
    await page.goto("/admin/inventory");
    await page.getByRole("button", { name: /\+ add item/i }).click();

    const submitBtn = page.getByRole("button", { name: /^add item$/i });
    await expect(submitBtn).toBeVisible();
    await expect(submitBtn).toBeEnabled();
    await expect(submitBtn).toHaveAttribute("type", "submit");

    const cancelBtn = page.getByRole("button", { name: /^cancel$/i });
    await expect(cancelBtn).toBeVisible();
    await expect(cancelBtn).toHaveAttribute("type", "button");
  });

  test("kitchen route renders the same migrated form (locked category variant)", async ({ page }) => {
    // `InventoryItemForm` is reused on /admin/kitchen/inventory with
    // categories=["kitchen"] (single locked option). Both routes share the
    // same component, so the kit migration covers both — pin a smoke test
    // here so a future regression on the kitchen entry point doesn't slip.
    await page.goto("/admin/kitchen/inventory");
    await page.getByRole("button", { name: /\+ add item/i }).click();

    // Scope to <main> so label/heading lookups can't accidentally bind to
    // chrome (sidebar, header) labels — same convention as the other tests
    // in this file.
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 2, name: /^add inventory item$/i })).toBeVisible();
    await expect(main.getByLabel(/^item name \*$/i)).toBeVisible();
    // Locked category — only the single Kitchen option should be present.
    const categorySelect = main.getByLabel(/^category \*$/i);
    await expect(categorySelect).toBeVisible();
    const options = await categorySelect.locator("option").allTextContents();
    expect(options).toEqual(["Kitchen"]);
  });
});
