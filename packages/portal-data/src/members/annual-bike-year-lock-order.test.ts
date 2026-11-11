import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.39: an annual bike reservation and the canonical-event backfill serialize on the
 * org row. The backfill inserts `legacy_camp_year_details`, which moves a year to an event, and it
 * can be rerun as a recovery step. Each reservation takes the org FOR SHARE before the member's
 * profile and before it reads the legacy year. The backfill takes every org FOR NO KEY UPDATE, in
 * id order, before its table locks. FOR SHARE conflicts with NO KEY UPDATE, so a reservation that
 * starts while the backfill runs waits, then reads the new legacy row and refuses. NO KEY UPDATE
 * does not conflict with the FOR KEY SHARE of a foreign-key check, so a profile insert that holds
 * ROW EXCLUSIVE on profiles does not deadlock with the backfill's SHARE lock on profiles.
 *
 * **Textual check.** It compares positions of named calls in source text. The integration test
 * `annual-bike-year.integration.test.ts` reproduces the wait.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (file: string) => readFileSync(join(REPO_ROOT, file), "utf8");

/** The source of `name`, ending where the next top-level declaration starts. */
function fn(file: string, name: string): string {
  const text = read(file);
  const start = text.search(new RegExp(`^(export )?(async )?function ${name}\\b`, "m"));
  expect(start, `${file} must declare ${name}`).toBeGreaterThan(-1);
  const rest = text.slice(start + 1);
  const next = rest.search(/^(export )?(async )?function /m);
  return text.slice(start, next === -1 ? text.length : start + 1 + next);
}

describe("annual bike reservations and the event backfill (playa-0i3qp.11.39)", () => {
  it.each([
    ["packages/portal-data/src/members/bikes.ts", "reserveMemberFleetBike"],
    ["apps/portal/src/app/api/member/bikes/route.ts", "POST"],
  ])("%s takes the org, then the member's profile, then reads the legacy year", (file, name) => {
    const body = fn(file, name);
    const org = body.indexOf("lockOrgShare(tx,");
    const profile = body.search(/\.from\(profiles\)[^;]*?\.for\("update"\)/);
    const refusal = body.indexOf("assertAnnualBikeYearOpen(tx,");
    expect(org, "org lock").toBeGreaterThan(-1);
    expect(profile, "profile lock after the org").toBeGreaterThan(org);
    expect(refusal, "legacy-year read after the profile").toBeGreaterThan(profile);
  });

  it("locks every org FOR NO KEY UPDATE, in id order, before the backfill's table locks", () => {
    // The backfill takes its locks through withBackfillLocks (playa-0i3qp.11.44, .11.5.15); lockOnce is
    // one attempt's acquisition.
    expect(fn("scripts/backfill-canonical-events.ts", "backfillCanonicalEvents")).toContain("withBackfillLocks(tx");
    const body = fn("scripts/backfill-locks.ts", "lockOnce");
    expect(body).not.toMatch(/organizations ORDER BY id FOR UPDATE/);
    const orgs = body.search(/SELECT id FROM public\.organizations ORDER BY id FOR NO KEY UPDATE/);
    const tables = body.indexOf("LOCK TABLE");
    expect(orgs).toBeGreaterThan(-1);
    expect(tables).toBeGreaterThan(orgs);
  });
});
