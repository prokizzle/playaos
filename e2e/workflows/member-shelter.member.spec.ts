/**
 * Member Shelter Workflow Tests
 *
 * Verifies shelter create, view, invite accept/decline, and delete flows
 * through the UI. Uses Supabase REST API for test data setup/teardown.
 *
 * Runs serially within this file to avoid state conflicts between tests
 * (all tests use the same worker's member-complete user).
 */

import { expect, getUserForWorker, test } from "../fixtures/auth-fixtures";
import { configuredCampYearForUser, openSeedDb } from "../helpers/annual-mirror-seed";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:64321";
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

/** Delete rows from a Supabase table via REST API */
async function supabaseDelete(request: import("@playwright/test").APIRequestContext, table: string, params: string) {
  await request.delete(`${SUPABASE_URL}/rest/v1/${table}?${params}`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
    },
  });
}

/** Insert a row into a Supabase table via REST API */
async function supabaseInsert(
  request: import("@playwright/test").APIRequestContext,
  table: string,
  data: Record<string, unknown>,
) {
  const res = await request.post(`${SUPABASE_URL}/rest/v1/${table}`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    data,
  });
  return res.json();
}

/** The camp year the seed configured for the owner's org (playa-0i3qp.11.5.18), not the clock year. */
async function seededCampYear(userId: string): Promise<number> {
  const sql = openSeedDb();
  try {
    return await configuredCampYearForUser(sql, userId);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Clean up all shelter data for a user */
async function cleanupUserShelters(request: import("@playwright/test").APIRequestContext, userId: string) {
  await supabaseDelete(request, "shelter_assignments", `user_id=eq.${userId}`);
  await supabaseDelete(request, "shelters", `owner_user_id=eq.${userId}`);
}

test.describe("Member Shelter Workflows @member", () => {
  // Run serially — tests share the same user and shelter state
  test.describe.configure({ mode: "serial" });

  test("create shelter → appears in shelter list", async ({ page, authenticateAs, request }, testInfo) => {
    const user = getUserForWorker("member-complete", testInfo.workerIndex);
    await cleanupUserShelters(request, user.id);

    await authenticateAs("member-complete");
    await page.goto("/member/shelter");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Shelter", exact: true })).toBeVisible();

    // Should see the "Create Your Own Shelter" section
    await expect(main.getByRole("heading", { name: "Create Your Own Shelter" })).toBeVisible();

    // Fill in shelter form
    await page.locator("#name").fill(`E2E Test Shelter W${testInfo.workerIndex}`);
    await page.locator("#shelter_type").selectOption("tent");

    // Wait for conditional dimension fields to appear
    const lengthInput = page.locator("#shelter_length_ft");
    await expect(lengthInput).toBeVisible();
    await lengthInput.fill("10");
    await page.locator("#shelter_width_ft").fill("8");
    await page.locator("#shelter_height_ft").fill("6");

    await page.locator("#max_occupants").clear();
    await page.locator("#max_occupants").fill("3");

    // Submit
    await page.getByRole("button", { name: "Create Shelter" }).click();

    // After creation, page reloads and shows "Your Shelter" section
    await expect(main.getByRole("heading", { name: "Your Shelter" })).toBeVisible({ timeout: 10_000 });
    await expect(main.getByText(`E2E Test Shelter W${testInfo.workerIndex}`)).toBeVisible();

    // Clean up
    await cleanupUserShelters(request, user.id);
  });

  test("delete shelter → returns to create form", async ({ page, authenticateAs, request }, testInfo) => {
    const user = getUserForWorker("member-complete", testInfo.workerIndex);
    await cleanupUserShelters(request, user.id);

    // Seed a shelter via REST API
    const shelters = await supabaseInsert(request, "shelters", {
      owner_user_id: user.id,
      name: `Delete Me W${testInfo.workerIndex}`,
      shelter_type: "tent",
      shelter_length_ft: 10,
      shelter_width_ft: 8,
      shelter_height_ft: 6,
      max_occupants: 2,
      year: await seededCampYear(user.id),
    });
    const shelterId = Array.isArray(shelters) ? shelters[0]?.id : shelters?.id;

    if (shelterId) {
      await supabaseInsert(request, "shelter_assignments", {
        shelter_id: shelterId,
        user_id: user.id,
        is_owner: true,
        status: "confirmed",
      });
    }

    await authenticateAs("member-complete");
    await page.goto("/member/shelter");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Your Shelter" })).toBeVisible();

    // Click delete button (trash icon — no text label, styled with text-error)
    await main.locator("button.text-error").first().click();

    // Confirmation should appear
    await expect(main.getByText(/cannot be undone/i)).toBeVisible();
    await main.getByRole("button", { name: "Confirm Delete" }).click();

    // Should return to create form after deletion
    await expect(main.getByRole("heading", { name: "Create Your Own Shelter" })).toBeVisible({
      timeout: 10_000,
    });
  });

  test("accept shelter invite → shelter visible", async ({ page, authenticateAs, request }, testInfo) => {
    const invitee = getUserForWorker("member-complete", testInfo.workerIndex);
    const owner = getUserForWorker("admin", testInfo.workerIndex);

    // Full cleanup for both users
    await cleanupUserShelters(request, invitee.id);
    await cleanupUserShelters(request, owner.id);

    // Create a shelter owned by admin
    const shelters = await supabaseInsert(request, "shelters", {
      owner_user_id: owner.id,
      name: `Admin Shelter W${testInfo.workerIndex}`,
      shelter_type: "shiftpod",
      max_occupants: 4,
      year: await seededCampYear(owner.id),
    });
    const shelterId = Array.isArray(shelters) ? shelters[0]?.id : shelters?.id;

    if (shelterId) {
      // Owner assignment
      await supabaseInsert(request, "shelter_assignments", {
        shelter_id: shelterId,
        user_id: owner.id,
        is_owner: true,
        status: "confirmed",
      });

      // Create invite for member-complete
      await supabaseInsert(request, "shelter_assignments", {
        shelter_id: shelterId,
        user_id: invitee.id,
        is_owner: false,
        status: "invited",
        invited_by: owner.id,
      });
    }

    await authenticateAs("member-complete");
    await page.goto("/member/shelter");

    const main = page.getByRole("main");

    // Should see pending invitation section
    await expect(main.getByRole("heading", { name: "Shelter Invitations" })).toBeVisible();

    // Accept the invite
    await main.getByRole("button", { name: "Accept" }).first().click();

    // After accepting, should see "Your Shelter" with the admin's shelter
    await expect(main.getByRole("heading", { name: "Your Shelter" })).toBeVisible({ timeout: 10_000 });

    // Clean up
    await cleanupUserShelters(request, invitee.id);
    await cleanupUserShelters(request, owner.id);
  });

  test("decline shelter invite → invite disappears", async ({ page, authenticateAs, request }, testInfo) => {
    const invitee = getUserForWorker("member-complete", testInfo.workerIndex);
    const owner = getUserForWorker("admin", testInfo.workerIndex);

    // Full cleanup for both users
    await cleanupUserShelters(request, invitee.id);
    await cleanupUserShelters(request, owner.id);

    // Create a shelter owned by admin
    const shelters = await supabaseInsert(request, "shelters", {
      owner_user_id: owner.id,
      name: `Decline Test W${testInfo.workerIndex}`,
      shelter_type: "hexayurt",
      max_occupants: 3,
      year: await seededCampYear(owner.id),
    });
    const shelterId = Array.isArray(shelters) ? shelters[0]?.id : shelters?.id;

    if (shelterId) {
      await supabaseInsert(request, "shelter_assignments", {
        shelter_id: shelterId,
        user_id: owner.id,
        is_owner: true,
        status: "confirmed",
      });

      await supabaseInsert(request, "shelter_assignments", {
        shelter_id: shelterId,
        user_id: invitee.id,
        is_owner: false,
        status: "invited",
        invited_by: owner.id,
      });
    }

    await authenticateAs("member-complete");
    await page.goto("/member/shelter");

    const main = page.getByRole("main");

    // Should see invitation
    await expect(main.getByRole("heading", { name: "Shelter Invitations" })).toBeVisible();

    // Decline the invite
    await main.getByRole("button", { name: "Decline" }).first().click();

    // After declining, the invite card component returns null (client-side)
    // so the Decline/Accept buttons should disappear
    await expect(main.getByRole("button", { name: "Decline" })).toBeHidden({
      timeout: 10_000,
    });

    // Clean up
    await cleanupUserShelters(request, owner.id);
  });
});
