/**
 * Bike Interest Survey Page E2E
 *
 * Verifies the dedicated /member/bike-interest survey page pre-fills from
 * existing state, persists changes, and reflects the change on reload.
 *
 * Seed contract (supabase/seed.sql):
 *   - worker 0's `member-complete` (slot 5) gets wants=TRUE + ebike for the
 *     current year.
 *   - Other workers don't get the row pre-set with bike fields, so we seed
 *     it explicitly in beforeEach for the concrete per-worker UUID.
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

test.describe("Bike interest survey page @member", () => {
  test("member can change their answer via /member/bike-interest", async ({
    page,
    request,
    authenticateAs,
  }, testInfo) => {
    const year = new Date().getFullYear();
    const user = getUserForWorker("member-complete", testInfo.workerIndex);

    await resetBikeState(request, user.id, year, {
      wants_bike_rental: true,
      bike_type_preference: "ebike",
    });

    await authenticateAs("member-complete");
    await page.goto("/member/bike-interest");

    await expect(page.getByRole("radio", { name: /yes, i.d like one/i })).toBeChecked();
    await expect(page.getByRole("radio", { name: /ebike/i })).toBeChecked();

    await page.getByRole("radio", { name: /no thanks/i }).check();
    await page.getByRole("button", { name: /^save$/i }).click();

    await expect(page.getByText(/saving/i)).toBeHidden({ timeout: 5000 });

    await page.reload();
    await expect(page.getByRole("radio", { name: /no thanks/i })).toBeChecked();
    await expect(page.getByRole("radio", { name: /yes, i.d like one/i })).not.toBeChecked();
  });
});
