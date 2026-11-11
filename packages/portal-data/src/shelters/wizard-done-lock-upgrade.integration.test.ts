// @vitest-environment node

import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: vi.fn() }));
vi.mock("./share-listing", () => ({ createShelterShareListing: vi.fn().mockResolvedValue(null) }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

/**
 * A legacy wizard create against an admin edit that sets the owner as an invitee's referrer
 * (#2440 review, playa-0i3qp.11.5.5), against real rows.
 *
 * The create marks the wizard done in its own transaction, and the participation writer locks the
 * owner FOR UPDATE. If the create first took the owner FOR NO KEY UPDATE, that is an upgrade. The
 * admin edit (`lockEditProfiles`) takes the referrer FOR KEY SHARE, then the edited member
 * FOR UPDATE, in id order. With the owner's id first: the edit holds the owner KEY SHARE and waits
 * for the member, while the create holds the member and waits to upgrade the owner (40P01).
 * Taking the owner FOR UPDATE in the create's first id-ordered pass makes the create wait for the
 * edit before it locks the member, so the two serialize.
 */
const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_ARCHIVE_WRITE_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_ARCHIVE_WRITE_TESTS=1 only with an isolated local Supabase database");
}
const enabled = requested && !!databaseUrl && localDatabase;
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const { createOwnedShelter } = await import("./owner");

const YEAR = 2097;
// The owner's id must sort first: that is the order in which the upgrade deadlocks.
const [owner, member] = [randomUUID(), randomUUID()].sort() as [string, string];
const ids = { org: randomUUID(), owner, member };

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** Resolve once another backend is blocked by `blockerPid`; fail well inside the 5 s test timeout. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend blocked on the holder");
}

describe.skipIf(!enabled)("legacy wizard create vs admin referrer edit lock order (playa-0i3qp.11.5.5)", () => {
  beforeAll(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset)
        VALUES (${ids.org}, 'Wizard lock camp', ${`wizard-lock-${ids.org}`}, 'theme_camp')`;
      for (const id of [ids.owner, ids.member]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 8)}, 'member', 'active')`;
      }
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${ids.org}, ${YEAR}, 'active')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.shelter_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shelters WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.profiles SET referred_by_user_id = NULL WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("waits for an admin edit holding the owner as referrer, with no deadlock", async () => {
    // Arrange: the holder stands in for writeAdminFullProfile on the member, setting the owner as
    // referrer. lockEditProfiles has taken the owner (lower id) FOR KEY SHARE and holds it.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR KEY SHARE`;
      await holder`SELECT id FROM public.profiles WHERE id = ${ids.owner} FOR KEY SHARE`;

      // Act: the owner's legacy wizard create, inviting the member.
      const create = createOwnedShelter(
        { orgId: ids.org, userId: ids.owner, supabaseUserId: ids.owner },
        { year: YEAR, shelterType: "tent", maxOccupants: 2, mateUserIds: [ids.member], completeWizard: true },
      );
      create.catch(() => undefined);
      await waitForBlockedBy(pid);
      // The edit's next lock: the member FOR UPDATE, then its update. A create that already held the
      // member would make this the deadlock's closing edge.
      await holder`SET LOCAL lock_timeout = '2s'`;
      await holder`SELECT id FROM public.profiles WHERE id = ${ids.member} FOR UPDATE`;
      await holder`UPDATE public.profiles SET referred_by_user_id = ${ids.owner} WHERE id = ${ids.member}`;
      await holder`COMMIT`;

      // Assert: the create ran after the edit and marked the owner's year done.
      await expect(create).resolves.toMatchObject({ shelterId: expect.any(String) });
      const [row] = await sql()<{ done: boolean }[]>`
        SELECT shelter_wizard_done AS done FROM public.member_camp_years
        WHERE org_id = ${ids.org} AND user_id = ${ids.owner} AND year = ${YEAR}`;
      expect(row?.done).toBe(true);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });
});
