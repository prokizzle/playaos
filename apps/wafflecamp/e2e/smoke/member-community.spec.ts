/**
 * Member Community Route Smoke Tests
 *
 * Verifies that community-related member pages load.
 */

import { expect, getUserForWorker, test } from "../fixtures/auth-fixtures";

test.describe("Member Community Pages @member", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("member-complete");
  });

  test("playa page loads", async ({ page }) => {
    await page.goto("/member/playa");
    await expect(page.getByRole("heading").first()).toBeVisible();
  });

  test("bikes page loads", async ({ page }) => {
    await page.goto("/member/bikes");
    await expect(page.getByRole("heading").first()).toBeVisible();
  });

  test("rideshare page loads", async ({ page }) => {
    await page.goto("/member/rideshare");
    await expect(page.getByRole("heading").first()).toBeVisible();
  });

  test("summer-camp page loads", async ({ page }) => {
    await page.goto("/member/summer-camp");
    await expect(page.getByRole("heading").first()).toBeVisible();
  });

  test("chat page loads", async ({ page }) => {
    await page.goto("/member/chat");
    await expect(page.getByRole("heading").first()).toBeVisible();
  });

  test("member profile detail page loads", async ({ page }) => {
    const memberId = getUserForWorker("member-complete", test.info().workerIndex).id;
    await page.goto(`/member/directory/${memberId}`);
    await expect(page.getByRole("main")).toBeVisible();
  });
});
