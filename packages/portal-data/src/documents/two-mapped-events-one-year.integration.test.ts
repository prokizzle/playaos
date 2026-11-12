// @vitest-environment node

/**
 * playa-0i3qp.11.101, against an isolated local Postgres. `legacy_camp_year_details` is keyed by
 * (org, event), so two events can map to one camp year. Then neither is the year's main event:
 * neither reads the year's legacy event-less rows (here meetings, through the shared
 * `eventOrSoleMappedYearRows` guard and a relational `findMany`). An event that is its year's sole
 * mapping still does.
 *
 * Reusable documents are the exception by design: an event-less waiver of the year serves every
 * event of that year and is signed per event, so a member of the second event is asked to sign it
 * for that event, and their signature for the first event does not satisfy the second. It is required
 * from a member with an application to the event or a member-visible participation in it, the members
 * who can sign one for it (playa-0i3qp.11.106): a self-registered participant signs through their
 * participation. A cancelled participant is not asked.
 */

import { meetingScopeCondition } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { meetings } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fetchEventMemberReadiness } from "../gates/bulk";
import { checkAllGates } from "../gates/index";
import { fetchGateCheckInput } from "../gates/server";
import { requiredDocuments } from "../members/bootstrap";
import { getMobileMemberDashboard } from "../members/mobile-dashboard";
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

/** Year two events map to. */
const SHARED_YEAR = 2046;
/** Year one event maps to alone. */
const SOLE_YEAR = 2047;
/** A year no event maps to: its event-less waiver serves none of them. */
const OTHER_YEAR = 2040;
/** A year whose one event has no legacy camp-year mapping (dated only). */
const UNMAPPED_YEAR = 2048;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  sole: randomUUID(),
  applicationA: randomUUID(),
  applicationB: randomUUID(),
  selfRegistered: randomUUID(),
  cancelledParticipant: randomUUID(),
  admin: randomUUID(),
  otherYearWaiver: randomUUID(),
  legacySharedTeam: randomUUID(),
  legacySoleTeam: randomUUID(),
  waiver: randomUUID(),
  meetingOfA: randomUUID(),
  legacySharedYear: randomUUID(),
  legacySoleYear: randomUUID(),
  unmapped: randomUUID(),
  embedMember: randomUUID(),
  applicationUnmapped: randomUUID(),
  unmappedWaiver: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function meetingIdsOf(eventId: string) {
  const rows = await dbAdmin.query.meetings.findMany({
    where: and(eq(meetings.orgId, ids.org), meetingScopeCondition(ids.org, { kind: "event", eventId })),
    columns: { id: true },
  });
  return rows.map((row) => row.id).sort();
}

describe.skipIf(!client)("two events mapped to one camp year (playa-0i3qp.11.101)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Two mapped events', ${`two-mapped-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active'),
          (${ids.selfRegistered}, ${ids.org}, ${ids.selfRegistered.slice(0, 12)}, 'member', 'active'),
          (${ids.cancelledParticipant}, ${ids.org}, ${ids.cancelledParticipant.slice(0, 12)}, 'member', 'active'),
          (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active')`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.eventA}, ${ids.org}, ${`a-${ids.eventA}`}, 'Spring burn', 'published',
          ${`${SHARED_YEAR}-05-01`}, ${`${SHARED_YEAR}-05-05`}, 'UTC', now()),
        (${ids.eventB}, ${ids.org}, ${`b-${ids.eventB}`}, 'Main burn', 'published',
          ${`${SHARED_YEAR}-08-25`}, ${`${SHARED_YEAR}-09-01`}, 'UTC', now()),
        (${ids.sole}, ${ids.org}, ${`s-${ids.sole}`}, 'Next burn', 'published',
          ${`${SOLE_YEAR}-08-25`}, ${`${SOLE_YEAR}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status) VALUES
        (${ids.org}, ${ids.eventA}, ${SHARED_YEAR}, 'finalized'),
        (${ids.org}, ${ids.eventB}, ${SHARED_YEAR}, 'finalized'),
        (${ids.org}, ${ids.sole}, ${SOLE_YEAR}, 'finalized')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.org}, ${ids.eventA}, ${ids.member}, 'confirmed'),
        (${ids.org}, ${ids.eventB}, ${ids.member}, 'confirmed'),
        (${ids.org}, ${ids.eventB}, ${ids.selfRegistered}, 'confirmed'),
        (${ids.org}, ${ids.eventA}, ${ids.selfRegistered}, 'confirmed'),
        (${ids.org}, ${ids.eventB}, ${ids.cancelledParticipant}, 'cancelled'),
        (${ids.org}, ${ids.eventA}, ${ids.admin}, 'confirmed'),
        (${ids.org}, ${ids.sole}, ${ids.admin}, 'confirmed')`;
      // Legacy year-keyed admin teams (no event), one per year, with the admin on both.
      await tx`INSERT INTO public.admin_teams (id, org_id, name, year) VALUES
        (${ids.legacySharedTeam}, ${ids.org}, 'Legacy shared-year team', ${SHARED_YEAR}),
        (${ids.legacySoleTeam}, ${ids.org}, 'Legacy sole-year team', ${SOLE_YEAR})`;
      await tx`INSERT INTO public.admin_team_members (org_id, team_id, user_id) VALUES
        (${ids.org}, ${ids.legacySharedTeam}, ${ids.admin}),
        (${ids.org}, ${ids.legacySoleTeam}, ${ids.admin})`;
      await tx`INSERT INTO public.meetings (id, org_id, event_id, year, title) VALUES
        (${ids.meetingOfA}, ${ids.org}, ${ids.eventA}, ${SHARED_YEAR}, 'Spring planning'),
        (${ids.legacySharedYear}, ${ids.org}, NULL, ${SHARED_YEAR}, 'Legacy shared-year meeting'),
        (${ids.legacySoleYear}, ${ids.org}, NULL, ${SOLE_YEAR}, 'Legacy sole-year meeting')`;
      // One reusable waiver for the shared year: no event, so every event of the year lists it.
      await tx`INSERT INTO public.documents
        (id, org_id, name, document_type, year, is_active, published_at, requires_esignature)
        VALUES (${ids.waiver}, ${ids.org}, 'Camp waiver', 'waiver', ${SHARED_YEAR}, true, now(), true),
          (${ids.otherYearWaiver}, ${ids.org}, 'Old camp waiver', 'waiver', ${OTHER_YEAR}, true, now(), true)`;
      // Signed for A only: the signature carries the application to A, so the trigger stamps event A.
      // The member applied to both events; the self-registered participant to neither.
      await tx`INSERT INTO public.applications (id, org_id, event_id, year, user_id, status) VALUES
        (${ids.applicationA}, ${ids.org}, ${ids.eventA}, ${SHARED_YEAR}, ${ids.member}, 'approved'),
        (${ids.applicationB}, ${ids.org}, ${ids.eventB}, ${SHARED_YEAR}, ${ids.member}, 'approved')`;
      await tx`INSERT INTO public.document_signatures (org_id, document_id, user_id, application_id, signer_name)
        VALUES (${ids.org}, ${ids.waiver}, ${ids.member}, ${ids.applicationA}, 'Member')`;
      // An unmapped event with a year's reusable waiver, signed through an anonymous embed: the
      // signature carries the application and no user (playa-0i3qp.11.49), and is still the member's.
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.embedMember}, ${ids.org}, ${ids.embedMember.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.unmapped}, ${ids.org}, ${`u-${ids.unmapped}`}, 'Unmapped burn', 'published',
          ${`${UNMAPPED_YEAR}-08-25`}, ${`${UNMAPPED_YEAR}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.org}, ${ids.unmapped}, ${ids.embedMember}, 'confirmed')`;
      await tx`INSERT INTO public.documents
        (id, org_id, name, document_type, year, is_active, published_at, requires_esignature)
        VALUES (${ids.unmappedWaiver}, ${ids.org}, 'Unmapped-year waiver', 'waiver', ${UNMAPPED_YEAR}, true, now(), true)`;
      await tx`INSERT INTO public.applications (id, org_id, event_id, year, user_id, status)
        VALUES (${ids.applicationUnmapped}, ${ids.org}, ${ids.unmapped}, ${UNMAPPED_YEAR}, ${ids.embedMember}, 'approved')`;
      await tx`INSERT INTO public.document_signatures (org_id, document_id, user_id, application_id, signer_name, signed_at)
        VALUES (${ids.org}, ${ids.unmappedWaiver}, NULL, ${ids.applicationUnmapped}, 'Embed signer', now())`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.document_signatures WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.documents WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.meetings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.admin_team_members WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.admin_teams WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("gives neither of two same-year mapped events the year's legacy rows", async () => {
    expect(await meetingIdsOf(ids.eventA)).toEqual([ids.meetingOfA]);
    expect(await meetingIdsOf(ids.eventB)).toEqual([]);
  });

  it("still gives a year's sole mapped event that year's legacy rows", async () => {
    expect(await meetingIdsOf(ids.sole)).toEqual([ids.legacySoleYear]);
  });

  it("asks the second event's member to sign the year's reusable waiver for that event", async () => {
    const context = { orgId: ids.org, profileId: ids.member };
    const inA = await requiredDocuments(context, { kind: "event", eventId: ids.eventA, year: SHARED_YEAR });
    const inB = await requiredDocuments(context, { kind: "event", eventId: ids.eventB, year: SHARED_YEAR });

    // Both events list the reusable waiver.
    expect(inA.all.map((row) => row.id)).toEqual([ids.waiver]);
    expect(inB.all.map((row) => row.id)).toEqual([ids.waiver]);
    // The signature for A satisfies A only.
    expect(inA.unsigned).toEqual([]);
    expect(inB.unsigned.map((row) => row.id)).toEqual([ids.waiver]);
  });

  it("requires the reusable waiver from a self-registered participant, who signs it by participation (playa-0i3qp.11.106)", async () => {
    const context = { orgId: ids.org, profileId: ids.selfRegistered };
    const scope = { kind: "event" as const, eventId: ids.eventB, year: SHARED_YEAR };

    // No application to B, but a confirmed participation in it: the year's waiver is asked for B.
    const before = await requiredDocuments(context, scope);
    expect(before.all.map((row) => row.id)).toEqual([ids.waiver]);
    expect(before.unsigned.map((row) => row.id)).toEqual([ids.waiver]);

    // Signed through the participation in B: the trigger gives the row event B and the member.
    const [signed] = await sql()<{ event_id: string; user_id: string }[]>`
      INSERT INTO public.document_signatures (org_id, document_id, participation_id, signer_name)
      SELECT ${ids.org}, ${ids.waiver}, p.id, 'Self-registered'
      FROM public.event_participations p
      WHERE p.org_id = ${ids.org} AND p.event_id = ${ids.eventB} AND p.profile_id = ${ids.selfRegistered}
      RETURNING event_id, user_id`;
    expect(signed).toEqual({ event_id: ids.eventB, user_id: ids.selfRegistered });
    const after = await requiredDocuments(context, scope);
    expect(after.unsigned).toEqual([]);
    expect(after.signedIds).toEqual([ids.waiver]);
    // The signature for B does not satisfy A, where the participant has not signed.
    const inA = await requiredDocuments(context, { kind: "event", eventId: ids.eventA, year: SHARED_YEAR });
    expect(inA.unsigned.map((row) => row.id)).toEqual([ids.waiver]);
  });

  it("does not ask a cancelled participant with no application for the reusable waiver", async () => {
    const context = { orgId: ids.org, profileId: ids.cancelledParticipant };
    const scope = { kind: "event" as const, eventId: ids.eventB, year: SHARED_YEAR };
    expect((await requiredDocuments(context, scope)).all).toEqual([]);
  });

  it("gives the bulk readiness gate a legacy admin team only for its year's sole mapped event", async () => {
    const adminRequirementsOf = async (eventId: string) => {
      const rows = await fetchEventMemberReadiness(ids.org, eventId);
      const requirements = rows.find((row) => row.id === ids.admin)?.gateResults.admin.requirements ?? [];
      // The admin gate ran (interviewer setup is always listed for an admin).
      expect(requirements.map((requirement) => requirement.id)).toContain("interviewer_setup");
      return requirements;
    };

    // Event A shares its year with B: the legacy team is neither's, so no team gate applies.
    const inA = await adminRequirementsOf(ids.eventA);
    expect(inA.find((requirement) => requirement.id === "admin_title")).toBeUndefined();
    // The sole-mapped event reads its year's legacy team, and the admin is on it.
    const inSole = await adminRequirementsOf(ids.sole);
    expect(inSole.find((requirement) => requirement.id === "admin_title")?.status).toBe("complete");
  });

  describe("admin-title gate parity: bulk readiness and the per-member gate (playa-0i3qp.11.101)", () => {
    /** The admin-title requirement of a gate result, or null when no team gate applies. */
    const adminTitleOf = (gates: ReturnType<typeof checkAllGates>) =>
      gates.admin.requirements.find((requirement) => requirement.id === "admin_title")?.status ?? null;
    const bulkAdminTitle = async (eventId: string) => {
      const row = (await fetchEventMemberReadiness(ids.org, eventId)).find((member) => member.id === ids.admin);
      if (!row) throw new Error(`no readiness row for the admin in ${eventId}`);
      return adminTitleOf(row.gateResults);
    };
    const memberAdminTitle = async (eventId: string, year: number) =>
      adminTitleOf(checkAllGates(await fetchGateCheckInput(ids.admin, ids.org, { kind: "event", eventId, year })));

    it.each([
      // A shares its year with B, so the year's legacy team is neither's: no team to join, no gate.
      ["an event sharing its year with another, with only a legacy team", "eventA", SHARED_YEAR, null],
      // The sole-mapped event reads its year's legacy team, and the admin is on it.
      ["the year's sole mapped event", "sole", SOLE_YEAR, "complete"],
    ] as const)("agrees for %s", async (_label, event, year, expected) => {
      const eventId = ids[event];
      expect(await memberAdminTitle(eventId, year)).toBe(expected);
      expect(await bulkAdminTitle(eventId)).toBe(expected);
    });
  });

  describe("waiver gate parity: bulk readiness and the per-member gate (playa-0i3qp.11.101)", () => {
    /** The waiver requirement of a gate result, or null when the waiver gate does not apply. */
    const waiverOf = (gates: ReturnType<typeof checkAllGates>) => {
      const all = Object.values(gates).flatMap((gate) => (typeof gate === "object" ? gate.requirements : []));
      return all.find((requirement) => requirement.id === "waiver")?.status ?? null;
    };
    const bulkWaiver = async (profileId: string, eventId: string) => {
      const row = (await fetchEventMemberReadiness(ids.org, eventId)).find((member) => member.id === profileId);
      if (!row) throw new Error(`no readiness row for ${profileId} in ${eventId}`);
      return waiverOf(row.gateResults);
    };
    const memberWaiver = async (profileId: string, eventId: string, year: number) =>
      waiverOf(checkAllGates(await fetchGateCheckInput(profileId, ids.org, { kind: "event", eventId, year })));

    it.each([
      ["the applicant who signed for A", "member", "eventA", SHARED_YEAR, "complete"],
      ["the applicant to A who has not signed for B", "member", "eventB", SHARED_YEAR, "incomplete"],
      [
        "a participant of A with no application who has not signed for A",
        "selfRegistered",
        "eventA",
        SHARED_YEAR,
        "incomplete",
      ],
      ["the same participant, signed for B by participation", "selfRegistered", "eventB", SHARED_YEAR, "complete"],
      ["an admin of the sole-mapped event with no waiver in its year", "admin", "sole", SOLE_YEAR, null],
    ] as const)("agrees for %s", async (_label, who, event, year, expected) => {
      const profileId = ids[who];
      const eventId = ids[event];
      expect(await memberWaiver(profileId, eventId, year)).toBe(expected);
      expect(await bulkWaiver(profileId, eventId)).toBe(expected);
    });

    it("never applies another year's event-less waiver", async () => {
      // OTHER_YEAR's waiver is published and event-less, yet no event of another year asks for it.
      const input = await fetchGateCheckInput(ids.admin, ids.org, {
        kind: "event",
        eventId: ids.sole,
        year: SOLE_YEAR,
      });
      expect(input.waiverApplicable).toBe(false);
    });
  });

  describe("an anonymous embed signature is the member's (Copilot #2476)", () => {
    const scope = { kind: "event" as const, eventId: ids.unmapped, year: UNMAPPED_YEAR };

    it("counts it in the member's required documents, so the reusable waiver is not outstanding", async () => {
      const docs = await requiredDocuments({ orgId: ids.org, profileId: ids.embedMember }, scope);
      expect(docs.all.map((row) => row.id)).toEqual([ids.unmappedWaiver]);
      expect(docs.unsigned).toEqual([]);
      expect(docs.signedIds).toEqual([ids.unmappedWaiver]);
    });

    it("counts it on the mobile dashboard", async () => {
      const dashboard = await getMobileMemberDashboard(ids.org, ids.embedMember, `${UNMAPPED_YEAR}-01-01`, scope);
      expect(dashboard.unsignedDocumentsCount).toBe(0);
    });

    it("satisfies the per-member and bulk waiver gates alike", async () => {
      const waiverOf = (gates: ReturnType<typeof checkAllGates>) => {
        const all = Object.values(gates).flatMap((gate) => (typeof gate === "object" ? gate.requirements : []));
        return all.find((requirement) => requirement.id === "waiver")?.status ?? null;
      };
      const member = waiverOf(checkAllGates(await fetchGateCheckInput(ids.embedMember, ids.org, scope)));
      const row = (await fetchEventMemberReadiness(ids.org, ids.unmapped)).find((m) => m.id === ids.embedMember);
      if (!row) throw new Error("no readiness row for the embed signer");
      expect(member).toBe("complete");
      expect(waiverOf(row.gateResults)).toBe("complete");
    });
  });
});
