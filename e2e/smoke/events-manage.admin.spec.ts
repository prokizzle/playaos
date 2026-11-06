/**
 * Organizer event management (playa-0i3qp.3): create a draft, edit it, publish it, then
 * archive it. Runs against the dedicated e2e camp; each run creates its own uniquely
 * named event, which ends archived (read-only) rather than deleted.
 */

import { expect, test } from "@playwright/test";

test.describe("Admin events — create, edit, publish, archive @admin", () => {
  test("an organizer manages an event through its lifecycle", async ({ page }) => {
    const suffix = Date.now().toString(36);
    const name = `E2E Regional ${suffix}`;
    const slug = `e2e-regional-${suffix}`;

    await page.goto("/admin/events");
    const main = page.getByRole("main");
    await main.getByRole("link", { name: "New event" }).first().click();

    await expect(main.getByRole("heading", { level: 1, name: "New event" })).toBeVisible({ timeout: 20_000 });
    await main.getByLabel("Event name").fill(name);
    await expect(main.getByLabel("URL name")).toHaveValue(slug);
    await main.getByLabel("Timezone").selectOption("America/Chicago");
    await expect(main.getByText("Local date in America/Chicago").first()).toBeVisible();
    await main.getByLabel("Start date").fill("2027-04-05");
    await main.getByLabel("End date").fill("2027-04-01");
    await main.getByRole("button", { name: "Create draft event" }).click();

    // The writer rejects the reversed dates and the form shows it on the end date.
    await expect(main.getByRole("alert")).toContainText("End date must be on or after start date");
    await main.getByLabel("End date").fill("2027-04-09");
    await main.getByRole("button", { name: "Create draft event" }).click();

    await expect(main.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 20_000 });
    await expect(main.getByText("Draft", { exact: true })).toBeVisible();
    await expect(main.getByText("America/Chicago")).toBeVisible();

    await main.getByRole("link", { name: "Edit event" }).click();
    await main.getByLabel("Location").fill("Austin, Texas");
    await main.getByRole("button", { name: "Save changes" }).click();
    await expect(main.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 20_000 });

    await main.getByRole("button", { name: "Publish event" }).click();
    await expect(main.getByText("Published", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(main.getByRole("button", { name: "Publish event" })).toHaveCount(0);

    await main.getByRole("link", { name: "Edit event" }).click();
    await expect(main.getByLabel("URL name")).toBeDisabled();
    await expect(main.getByLabel("Start date")).toBeDisabled();
    await expect(main.getByLabel("Timezone")).toBeDisabled();
    await expect(main.getByLabel("Event name")).toBeEnabled();
    await main.getByRole("link", { name: "Cancel" }).click();

    await main.getByRole("button", { name: "Archive event" }).click();
    await main.getByRole("button", { name: "Confirm archive" }).click();
    await expect(main.getByText("Archived", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(main.getByRole("button", { name: "Archive event" })).toHaveCount(0);

    await main.getByRole("link", { name: "View details" }).click();
    await expect(main.getByText("Archived events are read-only.")).toBeVisible();
    await expect(main.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  });

  test("an unknown event id renders not found", async ({ page }) => {
    await page.goto("/admin/events/00000000-0000-4000-8000-000000000000");

    await expect(page.getByRole("main").getByText("Event not found")).toBeVisible({ timeout: 20_000 });
  });
});
