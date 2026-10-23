/**
 * Admin Bike-Interest Nudge E2E
 *
 * Verifies that an admin can trigger the "Nudge unanswered" action on
 * /admin/bikes and an email lands in Mailpit for a seeded fully-onboarded
 * member with no recorded bike answer.
 *
 * Why slot 5 (`member-complete`): the nudge eligibility predicate requires
 * the full onboarding payload (transport_mode, shelter wizard or confirmed
 * shelter, profile completeness). Slot 4 (`member-incomplete`) intentionally
 * fails those checks, so it would be filtered out of the unanswered list.
 *
 * Seed contract: the modal/survey specs also operate on slot 5 but each
 * worker gets its own row, so concurrent specs do not collide. We override
 * `wants_bike_rental` back to NULL here so the nudge target exists.
 */
import type { APIRequestContext } from "@playwright/test";

import { expect, getUserForWorker, test } from "./fixtures/auth-fixtures";

const MAILPIT_BASE = process.env.MAILPIT_URL || "http://127.0.0.1:54324";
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

async function clearMailpit(): Promise<void> {
  const response = await fetch(`${MAILPIT_BASE}/api/v1/messages`, { method: "DELETE" });
  if (!response.ok) {
    throw new Error(`Mailpit cleanup failed: ${response.status} ${await response.text()}`);
  }
}

interface MailpitMessage {
  Subject: string;
  To?: Array<{ Address: string }>;
}

async function latestMessageTo(email: string): Promise<MailpitMessage | null> {
  const url = `${MAILPIT_BASE}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const body = (await res.json()) as { messages?: MailpitMessage[] };
  return body.messages?.[0] ?? null;
}

test.describe.configure({ mode: "serial" });

test.describe("Admin bike-interest nudge @admin", () => {
  test("admin can nudge unanswered members; email arrives in Mailpit", async ({
    page,
    request,
    authenticateAs,
  }, testInfo) => {
    const year = new Date().getFullYear();
    const unansweredUser = getUserForWorker("member-complete", testInfo.workerIndex);

    await resetBikeState(request, unansweredUser.id, year, {
      wants_bike_rental: null,
      bike_type_preference: null,
    });

    await clearMailpit();
    await authenticateAs("admin");

    await page.goto("/admin/bikes");
    await expect(page.getByRole("heading", { name: /bike interest/i })).toBeVisible();

    page.once("dialog", (d) => {
      void d.accept();
    });

    await page.getByRole("button", { name: /nudge unanswered/i }).click();

    await expect(page.getByText(/sent \d+/i)).toBeVisible({ timeout: 15_000 });

    await expect
      .poll(async () => (await latestMessageTo(unansweredUser.email))?.Subject ?? null, {
        timeout: 15_000,
        intervals: [500, 1000, 2000],
      })
      .toMatch(/bike/i);
  });
});
