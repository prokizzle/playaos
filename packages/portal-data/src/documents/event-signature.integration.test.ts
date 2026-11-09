// @vitest-environment node

/**
 * playa-0i3qp.11.49: a member who signed a legacy event-less waiver before event A existed is not
 * signed for A. Event readiness counts only a signature for A, and the member documents list now
 * agrees. A re-sign on A's page carries the member's application to A, and
 * sync_document_signature_event_id gives the new signature event A, which readiness then counts. A
 * member with no application to A cannot get a signature for A at all: the trigger refuses an
 * explicit event with no parent, so the page shows "needs an event waiver" instead of a sign action.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fetchEventMemberReadiness } from "../gates/bulk";
import { resolveSigningTarget } from "./event-signature";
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

const LEGACY_YEAR = 2043;
const ids = {
  org: randomUUID(),
  /** Applied to A, signed the legacy waiver: re-signs for A. */
  member: randomUUID(),
  /** Takes part in A with no application to A (invited), signed the legacy waiver. */
  invited: randomUUID(),
  /** Applied to A; an anonymous embed signed the legacy waiver on that application. */
  embedded: randomUUID(),
  embeddedApplication: randomUUID(),
  event: randomUUID(),
  application: randomUUID(),
  legacyWaiver: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** The member's waiver requirement status in event A's readiness, as the readiness report shows it. */
async function signedWaiverFor(profileId: string): Promise<boolean | undefined> {
  const rows = await fetchEventMemberReadiness(ids.org, ids.event);
  const row = rows.find((r) => r.id === profileId);
  if (!row) throw new Error(`${profileId} is missing from event readiness`);
  const { overallReadiness: _overall, ...gates } = row.gateResults;
  const waiver = Object.values(gates)
    .flatMap((gate) => gate.requirements)
    .find((requirement) => requirement.id === "waiver");
  if (!waiver) throw new Error("event readiness has no waiver requirement");
  return waiver.status === "complete";
}

async function signatureEvents(profileId: string) {
  const rows = await sql()<{ event_id: string | null }[]>`
    SELECT event_id FROM public.document_signatures
    WHERE org_id = ${ids.org} AND user_id = ${profileId} AND document_id = ${ids.legacyWaiver}
    ORDER BY signed_at`;
  return rows.map((row) => row.event_id);
}

describe.skipIf(!client)("event signatures on legacy documents (playa-0i3qp.11.49)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Legacy waiver', ${`legacy-waiver-${ids.org}`})`;
      for (const id of [ids.member, ids.invited, ids.embedded]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, 'member', 'active')`;
      }
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', 'published',
          ${`${LEGACY_YEAR + 1}-08-25`}, ${`${LEGACY_YEAR + 1}-09-01`}, 'UTC', now())`;
      // Event A was migrated from the legacy camp year, so its page lists that year's waiver.
      await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
        VALUES (${ids.org}, ${ids.event}, ${LEGACY_YEAR}, 'finalized')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed'),
               (${ids.org}, ${ids.event}, ${ids.invited}, 'confirmed'),
               (${ids.org}, ${ids.event}, ${ids.embedded}, 'confirmed')`;
      await tx`INSERT INTO public.applications (id, org_id, event_id, year, user_id, status)
        VALUES (${ids.application}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.member}, 'approved'),
               (${ids.embeddedApplication}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.embedded}, 'approved')`;
      await tx`INSERT INTO public.documents
        (id, org_id, name, document_type, year, is_active, published_at, requires_esignature)
        VALUES (${ids.legacyWaiver}, ${ids.org}, 'Camp waiver', 'waiver', ${LEGACY_YEAR}, true, now(), true)`;
      // An anonymous embed signed the legacy waiver on the embedded member's application to A: no
      // user, and the sync trigger gives it the application's event.
      await tx`INSERT INTO public.document_signatures (org_id, document_id, application_id, signer_name)
        VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.embeddedApplication}, 'Embedded')`;
      // Both members signed the legacy waiver before event A existed: an event-less signature.
      await tx`INSERT INTO public.document_signatures (org_id, document_id, user_id, signer_name)
        VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.member}, 'Member'),
               (${ids.org}, ${ids.legacyWaiver}, ${ids.invited}, 'Invited')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.document_signatures WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.documents WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("does not count a legacy event-less signature for event A", async () => {
    expect(await signatureEvents(ids.member)).toEqual([null]);
    expect(await signedWaiverFor(ids.member)).toBe(false);
  });

  it("re-signs for A through the application: the trigger sets event A and readiness counts it", async () => {
    // Arrange: the target signDocument resolves on A's page.
    const target = await resolveSigningTarget(ids.org, ids.member, null, ids.event);
    expect(target).toEqual({ kind: "event_application", eventId: ids.event, applicationId: ids.application });

    // Act: the insert signDocument makes, with no explicit event.
    await sql()`INSERT INTO public.document_signatures (org_id, document_id, user_id, signer_name, application_id)
      VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.member}, 'Member', ${ids.application})`;

    // Assert: the legacy signature is kept; the new one is for A, as the list and readiness read it.
    expect(await signatureEvents(ids.member)).toEqual([null, ids.event]);
    expect(await signedWaiverFor(ids.member)).toBe(true);
  });

  it("gives a member with no application to A no way to sign for A", async () => {
    expect(await resolveSigningTarget(ids.org, ids.invited, null, ids.event)).toEqual({ kind: "needs_event_waiver" });

    // The trigger refuses an explicit event with no parent for it, so no signature can count for A.
    await expect(
      sql()`INSERT INTO public.document_signatures (org_id, document_id, user_id, signer_name, event_id)
        VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.invited}, 'Invited', ${ids.event})`,
    ).rejects.toMatchObject({ code: "23503" });
    expect(await signedWaiverFor(ids.invited)).toBe(false);
  });

  it("counts an embed signature on the member's application to A, and refuses a second row for it", async () => {
    const [embed] = await sql()<{ event_id: string | null; user_id: string | null }[]>`
      SELECT event_id, user_id FROM public.document_signatures
      WHERE org_id = ${ids.org} AND application_id = ${ids.embeddedApplication}`;
    expect(embed).toEqual({ event_id: ids.event, user_id: null });
    expect(await signedWaiverFor(ids.embedded)).toBe(true);

    // The member's own sign on the same application is the row signDocument's duplicate check stops.
    await expect(
      sql()`INSERT INTO public.document_signatures (org_id, document_id, user_id, signer_name, application_id)
        VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.embedded}, 'Embedded', ${ids.embeddedApplication})`,
    ).rejects.toMatchObject({ code: "23505" });
  });
});
