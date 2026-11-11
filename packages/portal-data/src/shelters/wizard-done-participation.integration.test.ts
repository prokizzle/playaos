// @vitest-environment node

import { dbAdmin } from "@playa-os/db/client";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: vi.fn() }));
vi.mock("./share-listing", () => ({ createShelterShareListing: vi.fn().mockResolvedValue(null) }));
const logError = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError }));

/**
 * The shelter wizard flag through the shared participation writer, against real rows
 * (playa-0i3qp.11.5.5). An event shelter flags only its own event's camp details, and a member
 * with no participation in the event gets nothing written and a logged skip.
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
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const { createOwnedShelter } = await import("./owner");
const { writeShelterWizardDone } = await import("./wizard-done");

const ids = {
  org: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  owner: randomUUID(),
  outsider: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** Each event's wizard flag for a profile; an event with no details row is absent. */
async function wizardFlags(profileId: string): Promise<Record<string, boolean>> {
  const rows = await sql()<{ eventId: string; done: boolean }[]>`
    SELECT d.event_id AS "eventId", d.shelter_wizard_done AS done
    FROM public.camp_participation_details d
    JOIN public.event_participations p ON p.org_id = d.org_id AND p.id = d.participation_id
    WHERE d.org_id = ${ids.org} AND p.profile_id = ${profileId}`;
  return Object.fromEntries(rows.map((row) => [row.eventId, row.done]));
}

async function annualRows(profileId: string): Promise<number> {
  const [row] = await sql()<{ n: number }[]>`
    SELECT count(*)::int AS n FROM public.member_camp_years WHERE org_id = ${ids.org} AND user_id = ${profileId}`;
  return row?.n ?? 0;
}

describe.skipIf(!enabled)("shelter wizard flag through the participation writer (playa-0i3qp.11.5.5)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset) VALUES (${ids.org}, 'Wizard Camp', ${`wizard-done-${ids.org}`}, 'theme_camp')`;
      for (const id of [ids.owner, ids.outsider]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 8)}, 'member', 'active')`;
      }
      // Two events in one year with no legacy year mapping, so neither writes the annual row.
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset) VALUES
        (${ids.eventA}, ${ids.org}, 'wizard-a', 'Wizard A', 'published', '2099-06-01', '2099-06-05', 'America/Denver', 'theme_camp'),
        (${ids.eventB}, ${ids.org}, 'wizard-b', 'Wizard B', 'published', '2099-08-25', '2099-09-02', 'America/Denver', 'theme_camp')`;
      for (const eventId of [ids.eventA, ids.eventB]) {
        await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response)
          VALUES (${ids.org}, ${eventId}, ${ids.owner}, 'confirmed', 'attending')`;
      }
    });
  });

  beforeEach(() => logError.mockReset());

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.shelter_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shelters WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("flags only the shelter's event when the owner creates an event shelter", async () => {
    const actor = { orgId: ids.org, userId: ids.owner, supabaseUserId: ids.owner };
    await createOwnedShelter(actor, {
      eventId: ids.eventA,
      shelterType: "tent",
      maxOccupants: 1,
      completeWizard: true,
    });

    const flags = await wizardFlags(ids.owner);
    expect(flags[ids.eventA]).toBe(true);
    expect(flags[ids.eventB] ?? false).toBe(false);
    expect(await annualRows(ids.owner)).toBe(0);
    expect(logError).not.toHaveBeenCalled();
  });

  it("writes nothing and logs the skip for a member with no participation in the event", async () => {
    await dbAdmin.transaction((tx) =>
      writeShelterWizardDone(
        tx,
        { orgId: ids.org, profileId: ids.outsider, scope: { eventId: ids.eventA } },
        "requestShelterJoin.wizardDone",
        { assignmentId: "assignment-1" },
      ),
    );

    expect(await wizardFlags(ids.outsider)).toEqual({});
    expect(await annualRows(ids.outsider)).toBe(0);
    const [participation] = await sql()<{ n: number }[]>`
      SELECT count(*)::int AS n FROM public.event_participations WHERE org_id = ${ids.org} AND profile_id = ${ids.outsider}`;
    expect(participation?.n).toBe(0);
    expect(logError).toHaveBeenCalledOnce();
    expect(logError).toHaveBeenCalledWith(expect.any(Error), {
      action: "requestShelterJoin.wizardDone",
      extra: expect.objectContaining({ profileId: ids.outsider, scope: { eventId: ids.eventA } }),
    });
  });
});
