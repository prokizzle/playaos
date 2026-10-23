/**
 * Bike Interest Modal E2E
 *
 * Verifies the modal appears on /member when the signed-in member has no
 * answer recorded for the current camp year, and that submitting the form
 * dismisses it and prevents it from reappearing on reload.
 *
 * Seed contract (supabase/seed.sql):
 *   - `member-complete` is fully onboarded, so /member renders the portal
 *     instead of an upstream onboarding gate.
 *   - The spec upserts wants_bike_rental = NULL for the concrete per-worker
 *     member-complete UUID before sign-in so BikeInterestModalGate can render.
 */
import type { APIRequestContext } from "@playwright/test";

import { expect, getUserForWorker, test } from "./fixtures/auth-fixtures";

const SUPABASE_URL = process.env.SUPABASE_URL || "http://127.0.0.1:54321";
const SERVICE_ROLE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

async function resetBikeState(
  request: APIRequestContext,
  userId: string,
  year: number,
  state: { wants_bike_rental: boolean | null; bike_type_preference: string | null },
): Promise<void> {
  if (!SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY required for bike-interest E2E setup");
  }

  const upsertResponse = await request.post(`${SUPABASE_URL}/rest/v1/member_camp_years?on_conflict=user_id,year`, {
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    data: {
      user_id: userId,
      year,
      attendance_response: "attending",
      wants_bike_rental: state.wants_bike_rental,
      bike_type_preference: state.bike_type_preference,
    },
  });
  expect(upsertResponse.ok()).toBeTruthy();
}

test.describe("Bike interest modal @member", () => {
  test("modal appears on /member when unanswered, dismisses on save, stays dismissed on reload", async ({
    page,
    request,
    authenticateAs,
  }, testInfo) => {
    const year = new Date().getFullYear();
    const user = getUserForWorker("member-complete", testInfo.workerIndex);

    await resetBikeState(request, user.id, year, {
      wants_bike_rental: null,
      bike_type_preference: null,
    });

    await authenticateAs("member-complete");

    await page.goto("/member");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/will you want a camp bike/i);

    await dialog.getByRole("radio", { name: /yes, i.d like one/i }).check();
    await dialog.getByRole("radio", { name: /ebike/i }).check();
    await dialog.getByRole("button", { name: /^save$/i }).click();

    await expect(dialog).not.toBeVisible();

    // Reload should not re-render the modal: the gate suppresses it once an answer exists.
    await page.reload();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
