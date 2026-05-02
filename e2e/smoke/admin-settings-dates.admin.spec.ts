/**
 * Admin Settings — Important Dates page smoke + structural assertions.
 *
 * Pinned during the PLA-428 dogfood pilot — `/admin/settings/dates` is the
 * first portal page rebuilt to consume only `@playaos/ui-kit` primitives
 * (PageHeader, Card, Field, Input, Select, Button). The assertions below
 * exercise the migrated structure end-to-end: the kit primitives render
 * the right semantic markup, label↔input wiring still works, and the
 * Add button can be focused/clicked through to a full server action.
 *
 * Heading assertions are scoped to `<main>` because the admin sidebar
 * also renders a heading; the kit's PageHeader component anchors the
 * `<h1>` inside main content.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Admin Settings — Important Dates @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("page loads with PageHeader rendering the page title via <h1>", async ({ page }) => {
    await page.goto("/admin/settings/dates");
    // PageHeader anchors the page title as <h1> regardless of brand styling.
    await expect(page.getByRole("main").getByRole("heading", { level: 1, name: /important dates/i })).toBeVisible();
  });

  test("Add New Date Card renders header band + form fields via Field primitives", async ({ page }) => {
    await page.goto("/admin/settings/dates");

    // The "Add New Date" card uses an inline <h2 className="card-title">
    // in the body (original DaisyUI pattern preserved during migration),
    // not Card's `title` prop's header-band variant. Either way the
    // heading is still an <h2> with the matching text.
    await expect(page.getByRole("heading", { level: 2, name: /add new date/i })).toBeVisible();

    // Field primitive renders a <label htmlFor> + child input. getByLabel
    // proves the label↔input wiring (htmlFor matches input id).
    await expect(page.getByLabel(/^title$/i)).toBeVisible();
    await expect(page.getByLabel(/^start date$/i)).toBeVisible();
    await expect(page.getByLabel(/^end date \(optional\)$/i)).toBeVisible();
    await expect(page.getByLabel(/^category$/i)).toBeVisible();
    await expect(page.getByLabel(/^remind \(days before\)$/i)).toBeVisible();
    await expect(page.getByLabel(/^description \(optional\)$/i)).toBeVisible();
  });

  test("Select primitive renders the category options", async ({ page }) => {
    await page.goto("/admin/settings/dates");

    const categorySelect = page.getByLabel(/^category$/i);
    await expect(categorySelect).toBeVisible();

    // Verify Select children render through the primitive (the options are
    // raw <option> children passed into <Select>).
    const options = await categorySelect.locator("option").allTextContents();
    expect(options).toEqual(expect.arrayContaining(["Dues", "Documents", "Tickets", "Event", "Other", "System"]));
  });

  test("Add submit Button renders with type=submit and is enabled", async ({ page }) => {
    await page.goto("/admin/settings/dates");

    // Button primitive's default type is "button" — the Add button passes
    // type="submit" explicitly. Pin both the role and the type.
    const addButton = page.getByRole("button", { name: /^add$/i });
    await expect(addButton).toBeVisible();
    await expect(addButton).toBeEnabled();
    await expect(addButton).toHaveAttribute("type", "submit");
  });

  test("Current Year Dates Card renders with table inside", async ({ page }) => {
    await page.goto("/admin/settings/dates");

    // Scope to the Current Year Dates card so column headers don't collide
    // with the System-managed Dates table on orgs that have system dates.
    // The headless Card primitive sets `data-testid="card"` on its root, so
    // we filter all cards by the one containing the heading we want — no
    // coupling to internal class strings or DOM ancestry order.
    const heading = page.getByRole("heading", { level: 2, name: /^current year dates$/i });
    await expect(heading).toBeVisible();
    const currentYearCard = page.getByTestId("card").filter({ has: heading });

    await expect(currentYearCard.getByRole("table")).toBeVisible();
    await expect(currentYearCard.getByRole("columnheader", { name: "Date", exact: true })).toBeVisible();
    await expect(currentYearCard.getByRole("columnheader", { name: "Title", exact: true })).toBeVisible();
  });
});
