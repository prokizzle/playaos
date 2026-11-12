// @vitest-environment node

/**
 * playa-0i3qp.11.49: a member who signed a legacy event-less waiver before event A existed is not
 * signed for A. Event readiness counts only a signature for A, and the member documents list now
 * agrees. A re-sign on A's page carries the member's application to A, and
 * sync_document_signature_event_id gives the new signature event A, which readiness then counts. A
 * member with no application to A but a participation in it signs through the participation, from
 * which the trigger takes event A and the signer (playa-0i3qp.11.106). The trigger still refuses an
 * explicit event with no parent.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { fetchEventMemberReadiness } from "../gates/bulk";
import { resolveSigningTarget } from "./event-signature";
import { getMemberDocumentDownloadUrl, signMemberDocument } from "./member-signing";
import { randomUUID } from "node:crypto";

// The signed PDF is storage work, not the signature row these tests read.
vi.mock("./signed-pdf", () => ({ buildSignedPdf: vi.fn().mockResolvedValue({ pdfPath: "signed.pdf" }) }));
// A download URL names the path it signs, so the test can read which signature was chosen.
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  getSignedDownloadUrl: vi.fn(async (bucket: string, path: string) => `https://dl/${bucket}/${path}`),
  uploadFile: vi.fn(),
}));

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
  /** Applied to A, signed the legacy waiver: re-signs through signMemberDocument (playa-0i3qp.11.55). */
  resigner: randomUUID(),
  resignerApplication: randomUUID(),
  /** Applied to A, but the participation was cancelled: may not sign for A (#2358 review). */
  cancelled: randomUUID(),
  cancelledApplication: randomUUID(),
  /** Applied to published event A, but has no participation row in A at all (#2358 review). */
  nonParticipant: randomUUID(),
  nonParticipantApplication: randomUUID(),
  /** Signed the legacy waiver only for A (no event-less row): a legacy download keeps A's copy (#2358 review). */
  aOnly: randomUUID(),
  aOnlyApplication: randomUUID(),
  /** A legacy event-less row whose PDF failed (null), plus a signed copy for A (#2358 review). */
  failedLegacy: randomUUID(),
  failedLegacyApplication: randomUUID(),
  /** Holds only an anonymous embed signature, with a PDF, on their application to A (#2358 review). */
  embedPdf: randomUUID(),
  embedPdfApplication: randomUUID(),
  event: randomUUID(),
  application: randomUUID(),
  legacyWaiver: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/**
 * The member's waiver requirement status in event A's readiness, as the readiness report shows it.
 * Undefined when no waiver applies to the member on A.
 */
async function signedWaiverFor(profileId: string): Promise<boolean | undefined> {
  const rows = await fetchEventMemberReadiness(ids.org, ids.event);
  const row = rows.find((r) => r.id === profileId);
  if (!row) throw new Error(`${profileId} is missing from event readiness`);
  const { overallReadiness: _overall, ...gates } = row.gateResults;
  const waiver = Object.values(gates)
    .flatMap((gate) => gate.requirements)
    .find((requirement) => requirement.id === "waiver");
  if (!waiver) return undefined;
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
      for (const id of [
        ids.member,
        ids.invited,
        ids.embedded,
        ids.resigner,
        ids.cancelled,
        ids.nonParticipant,
        ids.aOnly,
        ids.failedLegacy,
        ids.embedPdf,
      ]) {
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
               (${ids.org}, ${ids.event}, ${ids.embedded}, 'confirmed'),
               (${ids.org}, ${ids.event}, ${ids.resigner}, 'confirmed'),
               (${ids.org}, ${ids.event}, ${ids.cancelled}, 'cancelled'),
               (${ids.org}, ${ids.event}, ${ids.aOnly}, 'confirmed'),
               (${ids.org}, ${ids.event}, ${ids.failedLegacy}, 'confirmed'),
               (${ids.org}, ${ids.event}, ${ids.embedPdf}, 'confirmed')`;
      await tx`INSERT INTO public.applications (id, org_id, event_id, year, user_id, status)
        VALUES (${ids.application}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.member}, 'approved'),
               (${ids.embeddedApplication}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.embedded}, 'approved'),
               (${ids.resignerApplication}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.resigner}, 'approved'),
               (${ids.cancelledApplication}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.cancelled}, 'approved'),
               (${ids.nonParticipantApplication}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.nonParticipant}, 'approved'),
               (${ids.aOnlyApplication}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.aOnly}, 'approved'),
               (${ids.failedLegacyApplication}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.failedLegacy}, 'approved'),
               (${ids.embedPdfApplication}, ${ids.org}, ${ids.event}, ${LEGACY_YEAR + 1}, ${ids.embedPdf}, 'approved')`;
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
               (${ids.org}, ${ids.legacyWaiver}, ${ids.invited}, 'Invited'),
               (${ids.org}, ${ids.legacyWaiver}, ${ids.resigner}, 'Resigner')`;
      // Signed only for A, through the application: the trigger gives the row event A.
      await tx`INSERT INTO public.document_signatures
        (org_id, document_id, user_id, application_id, signer_name, signed_pdf_path)
        VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.aOnly}, ${ids.aOnlyApplication}, 'A only', 'a-only.pdf')`;
      // The legacy event-less row has no PDF (generation failed); the later A row has one.
      await tx`INSERT INTO public.document_signatures (org_id, document_id, user_id, signer_name, signed_at)
        VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.failedLegacy}, 'Failed legacy', now() - interval '1 day')`;
      await tx`INSERT INTO public.document_signatures
        (org_id, document_id, user_id, application_id, signer_name, signed_pdf_path)
        VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.failedLegacy}, ${ids.failedLegacyApplication}, 'Failed legacy', 'failed-legacy-a.pdf')`;
      // An anonymous embed signed for A on the member's application, and its PDF rendered.
      await tx`INSERT INTO public.document_signatures (org_id, document_id, application_id, signer_name, signed_pdf_path)
        VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.embedPdfApplication}, 'Embed PDF', 'embed-a.pdf')`;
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

  it("signs for A through the participation of a member with no application to A (playa-0i3qp.11.106)", async () => {
    const [participation] = await sql()<{ id: string }[]>`
      SELECT id FROM public.event_participations
      WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.invited}`;
    expect(await resolveSigningTarget(ids.org, ids.invited, null, ids.event)).toEqual({
      kind: "event_participation",
      eventId: ids.event,
      participationId: participation?.id,
    });

    // The trigger still refuses an explicit event with no parent for it.
    await expect(
      sql()`INSERT INTO public.document_signatures (org_id, document_id, user_id, signer_name, event_id)
        VALUES (${ids.org}, ${ids.legacyWaiver}, ${ids.invited}, 'Invited', ${ids.event})`,
    ).rejects.toMatchObject({ code: "23503" });
    // The member can sign it for A, so the year's reusable waiver is required of them again (the
    // #2476 carve-out is reverted) and is outstanding until they do.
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

  describe("signMemberDocument (playa-0i3qp.11.55)", () => {
    const sign = (profileId: string, renderedEventId: string | null) =>
      signMemberDocument({ orgId: ids.org, profileId, documentId: ids.legacyWaiver, renderedEventId });

    it("re-signs for A over a legacy signature: the new row has event A and the application", async () => {
      const result = await sign(ids.resigner, ids.event);
      expect(result.ok).toBe(true);

      const rows = await sql()<{ event_id: string | null; application_id: string | null }[]>`
        SELECT event_id, application_id FROM public.document_signatures
        WHERE org_id = ${ids.org} AND user_id = ${ids.resigner} AND document_id = ${ids.legacyWaiver}
        ORDER BY signed_at`;
      expect(rows).toEqual([
        { event_id: null, application_id: null },
        { event_id: ids.event, application_id: ids.resignerApplication },
      ]);
      expect(await signedWaiverFor(ids.resigner)).toBe(true);
    });

    it("downloads the copy for the requested scope when the member holds two signatures (#2358 review)", async () => {
      // Arrange: the resigner now has the legacy event-less row and the row for A; tell them apart.
      await sql()`UPDATE public.document_signatures SET signed_pdf_path = 'legacy.pdf'
        WHERE org_id = ${ids.org} AND user_id = ${ids.resigner} AND event_id IS NULL`;
      await sql()`UPDATE public.document_signatures SET signed_pdf_path = 'event-a.pdf'
        WHERE org_id = ${ids.org} AND user_id = ${ids.resigner} AND event_id = ${ids.event}`;
      const download = (renderedEventId: string | null | undefined) =>
        getMemberDocumentDownloadUrl({
          orgId: ids.org,
          profileId: ids.resigner,
          documentId: ids.legacyWaiver,
          renderedEventId,
        });

      // Act + assert: event A gets A's copy, the annual path the legacy one.
      expect(await download(ids.event)).toEqual({
        ok: true,
        value: { url: "https://dl/signed-pdfs/event-a.pdf", signed: true },
      });
      expect(await download(null)).toEqual({
        ok: true,
        value: { url: "https://dl/signed-pdfs/legacy.pdf", signed: true },
      });
      // A legacy call with no scope prefers the event-less copy.
      expect(await download(undefined)).toEqual({
        ok: true,
        value: { url: "https://dl/signed-pdfs/legacy.pdf", signed: true },
      });
    });

    it("keeps a legacy no-scope download on the member's only signed copy, for A (#2358 review)", async () => {
      const download = (renderedEventId?: string | null) =>
        getMemberDocumentDownloadUrl({
          orgId: ids.org,
          profileId: ids.aOnly,
          documentId: ids.legacyWaiver,
          renderedEventId,
        });

      expect(await download()).toEqual({ ok: true, value: { url: "https://dl/signed-pdfs/a-only.pdf", signed: true } });
      expect(await download(ids.event)).toMatchObject({ ok: true, value: { signed: true } });
      // An explicit annual request stays strict: there is no event-less signature, so the source.
      expect(await download(null)).toMatchObject({ ok: false, code: "validation" });
    });

    it("skips a legacy row whose PDF failed on a no-scope download, returning A's copy (#2358 review)", async () => {
      const download = (renderedEventId?: string | null) =>
        getMemberDocumentDownloadUrl({
          orgId: ids.org,
          profileId: ids.failedLegacy,
          documentId: ids.legacyWaiver,
          renderedEventId,
        });

      expect(await signatureEvents(ids.failedLegacy)).toEqual([null, ids.event]);
      expect(await download()).toEqual({
        ok: true,
        value: { url: "https://dl/signed-pdfs/failed-legacy-a.pdf", signed: true },
      });
      // A strict annual request still reads only the event-less row, which has no PDF: the source.
      expect(await download(null)).toMatchObject({ ok: false, code: "validation" });
    });

    it("downloads the member's embed signature for A, as the shared loader counts it (#2358 review)", async () => {
      const download = (renderedEventId?: string | null) =>
        getMemberDocumentDownloadUrl({
          orgId: ids.org,
          profileId: ids.embedPdf,
          documentId: ids.legacyWaiver,
          renderedEventId,
        });
      const signed = { ok: true, value: { url: "https://dl/signed-pdfs/embed-a.pdf", signed: true } };

      expect(await download(ids.event)).toEqual(signed);
      expect(await download()).toEqual(signed);
      // The embed row is for A, so the annual path has no signed copy: it falls back to the source.
      expect(await download(null)).toMatchObject({ ok: false, code: "validation" });
    });

    it("refuses a second sign for A, and an annual sign over the legacy signature, as conflicts", async () => {
      expect(await sign(ids.resigner, ids.event)).toMatchObject({ ok: false, code: "conflict" });
      expect(await sign(ids.resigner, null)).toMatchObject({ ok: false, code: "conflict" });
      expect(await signatureEvents(ids.resigner)).toEqual([null, ids.event]);
    });

    it("refuses a retained application whose participation in A was cancelled (#2358 review)", async () => {
      expect(await sign(ids.cancelled, ids.event)).toMatchObject({ ok: false, code: "not_found" });
      expect(await signatureEvents(ids.cancelled)).toEqual([]);
    });

    it("refuses a retained application to published A with no participation row in A (#2358 review)", async () => {
      expect(await sign(ids.nonParticipant, ids.event)).toMatchObject({ ok: false, code: "not_found" });
      expect(await signatureEvents(ids.nonParticipant)).toEqual([]);
    });

    it("signs a participant with no application to A for A, which readiness counts (playa-0i3qp.11.106)", async () => {
      expect(await sign(ids.invited, ids.event)).toMatchObject({ ok: true });
      // The legacy event-less row is kept; the new one takes event A and the member from the participation.
      expect(await signatureEvents(ids.invited)).toEqual([null, ids.event]);
      const [row] = await sql()<{ user_id: string; participation_id: string | null; application_id: string | null }[]>`
        SELECT user_id, participation_id, application_id FROM public.document_signatures
        WHERE org_id = ${ids.org} AND user_id = ${ids.invited} AND event_id = ${ids.event}`;
      expect(row).toMatchObject({ user_id: ids.invited, application_id: null });
      expect(row?.participation_id).not.toBeNull();
      expect(await signedWaiverFor(ids.invited)).toBe(true);
      // A second sign for A is the duplicate the participation path stops.
      expect(await sign(ids.invited, ids.event)).toMatchObject({ ok: false, code: "conflict" });
    });
  });
});
