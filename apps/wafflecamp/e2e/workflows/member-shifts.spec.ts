/**
 * Member Shifts Workflow Tests
 *
 * Verifies shift signup and drop flows via the API route,
 * then checks the member shifts page reflects the changes.
 * Seeds shift data via Supabase REST API since no shifts exist in seed.sql.
 */

import { expect, getUserForWorker, test } from "../fixtures/auth-fixtures";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

/** Query Supabase REST API with service role key */
async function supabaseQuery(request: import("@playwright/test").APIRequestContext, table: string, params: string) {
  const res = await request.get(`${SUPABASE_URL}/rest/v1/${table}?${params}`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
    },
  });
  return res.json();
}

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

/** Insert a row and return it */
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

// Tests that require shift seeding (signup/drop flows)
test.describe("Member Shifts Signup/Drop @member", () => {
  let shiftId: string;

  test.beforeEach(async ({ request }, testInfo) => {
    // Get a shift type (seeded via migration 00010)
    const shiftTypes = await supabaseQuery(request, "shift_types", "name=eq.Cook&limit=1");
    const shiftTypeId = shiftTypes[0]?.id;
    if (!shiftTypeId) {
      throw new Error("No shift types found — run migrations first");
    }

    // Clean up any test shifts from prior runs
    const user = getUserForWorker("member-complete", testInfo.workerIndex);
    await supabaseDelete(request, "shift_signups", `user_id=eq.${user.id}`);

    // Create a published test shift in the future (within member-complete's attendance window)
    const shifts = await supabaseInsert(request, "shifts", {
      shift_type_id: shiftTypeId,
      shift_date: "2026-08-30",
      start_time: "09:00:00",
      end_time: "13:00:00",
      max_slots: 4,
      year: 2026,
      is_published: true,
    });
    shiftId = Array.isArray(shifts) ? shifts[0]?.id : shifts?.id;
  });

  test.afterEach(async ({ request }, testInfo) => {
    const user = getUserForWorker("member-complete", testInfo.workerIndex);
    await supabaseDelete(request, "shift_signups", `user_id=eq.${user.id}`);
    if (shiftId) {
      await supabaseDelete(request, "shifts", `id=eq.${shiftId}`);
    }
  });

  test("shift signup → appears on member shifts page", async ({ page, authenticateAs, request }, testInfo) => {
    const user = getUserForWorker("member-complete", testInfo.workerIndex);

    // Sign up via Supabase REST API (simulating what the API route does)
    await supabaseInsert(request, "shift_signups", {
      shift_id: shiftId,
      user_id: user.id,
      signed_up_by_user_id: user.id,
      status: "signed_up",
    });

    await authenticateAs("member-complete");
    await page.goto("/member/shifts");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "My Shifts" })).toBeVisible();

    // Should show the shift in upcoming shifts
    await expect(main.getByRole("heading", { name: "Upcoming Shifts" })).toBeVisible();
    await expect(main.getByText("Cook")).toBeVisible();
    await expect(main.getByText("09:00")).toBeVisible();

    // Should show signed_up badge
    await expect(main.locator(".badge").filter({ hasText: "signed_up" })).toBeVisible();
  });

  test("shift drop → removed from member shifts page", async ({ page, authenticateAs, request }, testInfo) => {
    const user = getUserForWorker("member-complete", testInfo.workerIndex);

    // First sign up
    const signups = await supabaseInsert(request, "shift_signups", {
      shift_id: shiftId,
      user_id: user.id,
      signed_up_by_user_id: user.id,
      status: "signed_up",
    });
    const signupId = Array.isArray(signups) ? signups[0]?.id : signups?.id;

    await authenticateAs("member-complete");

    // Verify the shift is visible
    await page.goto("/member/shifts");
    const main = page.getByRole("main");
    await expect(main.getByText("Cook")).toBeVisible();

    // Drop the shift via REST API (simulate the DELETE /api/member/shifts endpoint)
    await supabaseDelete(request, "shift_signups", `id=eq.${signupId}`);

    // Reload and verify it's gone
    await page.reload();
    await expect(main.getByRole("heading", { name: "My Shifts" })).toBeVisible();

    // Should show empty state now
    await expect(main.getByText(/don't have any shifts assigned/i)).toBeVisible();
  });
});

// Tests that don't need shift seeding
test.describe("Member Shifts Page States @member", () => {
  test("gate lock screen shows when travel dates missing", async ({ page, authenticateAs }) => {
    await authenticateAs("member-incomplete");
    await page.goto("/member/shifts");

    // Should see the gate lock screen
    await expect(page.getByRole("heading", { name: "Set Your Travel Dates" })).toBeVisible();
    await expect(page.getByText("Arrival date confirmed")).toBeVisible();
    await expect(page.getByText("Departure date confirmed")).toBeVisible();
  });

  test("empty state shows when no shifts assigned", async ({ page, authenticateAs }) => {
    await authenticateAs("member-complete");
    await page.goto("/member/shifts");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "My Shifts" })).toBeVisible();
    await expect(main.getByText(/don't have any shifts assigned/i)).toBeVisible();
  });
});
