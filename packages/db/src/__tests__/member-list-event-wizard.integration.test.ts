// @vitest-environment node

/**
 * playa-0i3qp.11.2.69: on the event path the admin member list reads the shelter-wizard state from
 * the selected event's participation details, never the annual member_camp_years row. Two events in
 * one year; the member finished the wizard for one of them only.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getMemberListEnrichment } from "../queries/profiles";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const YEAR = 2041;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  outsider: randomUUID(),
  done: randomUUID(),
  open: randomUUID(),
  doneParticipation: randomUUID(),
  openParticipation: randomUUID(),
};

describe.skipIf(!client)("member list shelter-wizard state per event (playa-0i3qp.11.2.69)", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Event wizard', ${`event-wizard-${ids.org}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.done}, ${ids.org}, 'main', 'Main burn', 'published', ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC'),
        (${ids.open}, ${ids.org}, 'spring', 'Spring burn', 'published', ${`${YEAR}-05-01`}, ${`${YEAR}-05-03`}, 'UTC')`;
      for (const id of [ids.member, ids.outsider]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, 'member', 'active')`;
      }
      await tx`INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.doneParticipation}, ${ids.org}, ${ids.done}, ${ids.member}, 'confirmed', 'attending'),
        (${ids.openParticipation}, ${ids.org}, ${ids.open}, ${ids.member}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.camp_participation_details (org_id, event_id, participation_id, shelter_wizard_done) VALUES
        (${ids.org}, ${ids.done}, ${ids.doneParticipation}, true),
        (${ids.org}, ${ids.open}, ${ids.openParticipation}, false)`;
      // The annual mirror says done for both members.
      await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response, shelter_wizard_done) VALUES
        (${ids.org}, ${ids.member}, ${YEAR}, 'attending', true),
        (${ids.org}, ${ids.outsider}, ${YEAR}, 'attending', true)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  const wizard = async (eventId?: string) => {
    const result = await getMemberListEnrichment(ids.org, [ids.member, ids.outsider], YEAR, eventId ? { eventId } : {});
    return [result.get(ids.member)?.shelterWizardDone, result.get(ids.outsider)?.shelterWizardDone];
  };

  it("reports each event's own wizard state, and none for a member not in the event", async () => {
    expect(await wizard(ids.done)).toEqual([true, null]);
    expect(await wizard(ids.open)).toEqual([false, null]);
  });

  it("keeps the annual wizard state on the annual path", async () => {
    expect(await wizard()).toEqual([true, true]);
  });
});
