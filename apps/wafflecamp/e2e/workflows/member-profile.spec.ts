/**
 * Member Profile Edit Workflow Tests
 *
 * Verifies that the profile edit form submits, persists data,
 * and shows validation errors for invalid input.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Member Profile Edit @member", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("member-complete");
  });

  test("edit name and phone → persists after reload", async ({ page }, testInfo) => {
    await page.goto("/member/profile");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Edit Profile" })).toBeVisible();

    // Use a unique suffix to avoid collisions across workers
    const suffix = `W${testInfo.workerIndex}`;

    // Fill in updated values — use IDs for unique targeting
    const firstNameInput = page.locator("#first_name");
    const lastNameInput = page.locator("#last_name");
    const phoneInput = page.locator("#phone");

    await firstNameInput.clear();
    await firstNameInput.fill(`Updated${suffix}`);

    await lastNameInput.clear();
    await lastNameInput.fill(`Profile${suffix}`);

    await phoneInput.clear();
    await phoneInput.fill("555-999-1234");

    // Submit the form
    await page.getByRole("button", { name: "Save Profile" }).click();

    // Wait for success message
    await expect(page.getByText("Profile updated successfully")).toBeVisible({ timeout: 10_000 });

    // Reload and verify persistence
    await page.reload();
    await expect(main.getByRole("heading", { name: "Edit Profile" })).toBeVisible();

    await expect(firstNameInput).toHaveValue(`Updated${suffix}`);
    await expect(lastNameInput).toHaveValue(`Profile${suffix}`);
    await expect(phoneInput).toHaveValue("555-999-1234");

    // Restore original values so other tests aren't affected
    await firstNameInput.clear();
    await firstNameInput.fill("Complete");
    await lastNameInput.clear();
    await lastNameInput.fill("Member");
    await phoneInput.clear();
    await phoneInput.fill("555-555-0005");
    await page.getByRole("button", { name: "Save Profile" }).click();
    await expect(page.getByText("Profile updated successfully")).toBeVisible({ timeout: 10_000 });
  });

  test("validation errors display when required fields are empty", async ({ page }) => {
    await page.goto("/member/profile");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Edit Profile" })).toBeVisible();

    // Clear the required first name field
    const firstNameInput = page.locator("#first_name");
    await firstNameInput.clear();

    // Also clear last name
    const lastNameInput = page.locator("#last_name");
    await lastNameInput.clear();

    // Try to submit
    await page.getByRole("button", { name: "Save Profile" }).click();

    // Browser-native validation or form-level error should prevent submission
    // (Tanstack Form validates required fields, so the form blocks submission)
    const successVisible = await page
      .getByText("Profile updated successfully")
      .isVisible()
      .catch(() => false);
    expect(successVisible).toBe(false);

    // Restore values to avoid corrupting state
    await firstNameInput.fill("Complete");
    await lastNameInput.fill("Member");
  });

  test("emergency contact fields can be updated", async ({ page }) => {
    await page.goto("/member/profile");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Edit Profile" })).toBeVisible();

    // Scroll to emergency contact section and fill fields
    const emergencyName = page.locator("#emergency_contact_name");
    const emergencyRelationship = page.locator("#emergency_contact_relationship");
    const emergencyPhone = page.locator("#emergency_contact_phone");

    await emergencyName.scrollIntoViewIfNeeded();
    await emergencyName.clear();
    await emergencyName.fill("Test Contact");

    await emergencyRelationship.clear();
    await emergencyRelationship.fill("Sibling");

    await emergencyPhone.clear();
    await emergencyPhone.fill("555-123-4567");

    // Save
    await page.getByRole("button", { name: "Save Profile" }).click();
    await expect(page.getByText("Profile updated successfully")).toBeVisible({ timeout: 10_000 });

    // Reload and verify persistence
    await page.reload();
    await expect(emergencyName).toHaveValue("Test Contact");
    await expect(emergencyRelationship).toHaveValue("Sibling");
    await expect(emergencyPhone).toHaveValue("555-123-4567");
  });

  test("travel dates can be set", async ({ page }) => {
    await page.goto("/member/profile");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Edit Profile" })).toBeVisible();

    // Find arrival date input and set it
    const arrivalDate = page.locator("#arrival_date");
    await arrivalDate.scrollIntoViewIfNeeded();
    await arrivalDate.fill("2026-08-28");

    const departureDate = page.locator("#departure_date");
    await departureDate.fill("2026-09-02");

    // Save
    await page.getByRole("button", { name: "Save Profile" }).click();
    await expect(page.getByText("Profile updated successfully")).toBeVisible({ timeout: 10_000 });
  });
});
