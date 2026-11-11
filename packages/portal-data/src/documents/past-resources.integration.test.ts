// @vitest-environment node

/**
 * playa-0i3qp.11.2.68: past resources follow event participation, against an isolated local Postgres
 * (ADR-132). A member sees the resources of each published or archived event they took part in,
 * placed under that event's year, plus earlier annual resources. A draft event, the current event, a
 * same-year sibling, a declined participation and a non-participant never see them. The download
 * check uses the same rule, and signing an archived event's document stays refused.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { DocumentOperationError, memberDocumentPage, sourceDocumentDownloadUrl } from "./admin";
import { listMemberPastResources } from "./member-past-resources";
import { signMemberDocument } from "./member-signing";
import { randomUUID } from "node:crypto";

vi.mock("./signed-pdf", () => ({ buildSignedPdf: vi.fn().mockResolvedValue({ pdfPath: "signed.pdf" }) }));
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

const YEAR = 2047;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  declined: randomUUID(),
  outsider: randomUUID(),
  spring: randomUUID(),
  main: randomUUID(),
  draft: randomUUID(),
  legacy: randomUUID(),
  current: randomUUID(),
  sibling: randomUUID(),
  // Mapped to camp year YEAR, but it starts the next year.
  bridge: randomUUID(),
};
const DOCS = {
  springMap: { id: randomUUID(), event: ids.spring, name: "Spring map", year: YEAR - 1 },
  mainGuide: { id: randomUUID(), event: ids.main, name: "Main guide", year: YEAR - 1 },
  draftNotes: { id: randomUUID(), event: ids.draft, name: "Draft notes", year: YEAR - 1 },
  // Tagged with the current year, but its event was migrated from an earlier legacy camp year.
  legacyPlan: { id: randomUUID(), event: ids.legacy, name: "Legacy plan", year: YEAR },
  currentRoster: { id: randomUUID(), event: ids.current, name: "Current roster", year: YEAR },
  siblingRoster: { id: randomUUID(), event: ids.sibling, name: "Sibling roster", year: YEAR },
  annualOld: { id: randomUUID(), event: null, name: "Annual handbook", year: YEAR - 1 },
  annualNow: { id: randomUUID(), event: null, name: "Annual now", year: YEAR },
};
const pathOf = (id: string) => `${ids.org}/${id}.pdf`;

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function seedEvents(tx: postgres.TransactionSql) {
  const events = [
    [ids.spring, "Spring burn", "published", `${YEAR - 1}-05-01`],
    [ids.main, "Main burn", "archived", `${YEAR - 1}-08-25`],
    [ids.draft, "Draft burn", "draft", `${YEAR - 1}-10-01`],
    [ids.legacy, "Legacy burn", "archived", `${YEAR}-01-10`],
    [ids.current, "Current burn", "published", `${YEAR}-08-25`],
    [ids.sibling, "Sibling burn", "published", `${YEAR}-05-01`],
    [ids.bridge, "Bridge burn", "published", `${YEAR + 1}-01-05`],
  ] as const;
  for (const [id, name, status, start] of events) {
    await tx`INSERT INTO public.events
      (id, org_id, slug, name, status, start_date, end_date, timezone, published_at)
      VALUES (${id}, ${ids.org}, ${`e-${id}`}, ${name}, ${status}, ${start}, ${start}, 'UTC',
        ${status === "draft" ? null : new Date()})`;
  }
  await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
    VALUES (${ids.org}, ${ids.legacy}, ${YEAR - 3}, 'finalized'), (${ids.org}, ${ids.bridge}, ${YEAR}, 'finalized')`;
}

async function seedParticipations(tx: postgres.TransactionSql) {
  for (const event of [ids.spring, ids.main, ids.draft, ids.legacy, ids.current, ids.sibling, ids.bridge]) {
    await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
      VALUES (${ids.org}, ${event}, ${ids.member}, 'confirmed')`;
  }
  await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
    VALUES (${ids.org}, ${ids.main}, ${ids.declined}, 'declined')`;
}

async function seedDocuments(tx: postgres.TransactionSql) {
  for (const doc of Object.values(DOCS)) {
    await tx`INSERT INTO public.documents
      (id, org_id, name, document_type, year, event_id, file_path, is_active, published_at)
      VALUES (${doc.id}, ${ids.org}, ${doc.name}, 'resource', ${doc.year}, ${doc.event}, ${pathOf(doc.id)}, true, now())`;
  }
}

const names = (rows: { name: string }[]) => rows.map((row) => row.name);

describe.skipIf(!client)("past resources follow event participation (playa-0i3qp.11.2.68)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Past resources', ${`past-resources-${ids.org}`})`;
      for (const id of [ids.member, ids.declined, ids.outsider]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, 'member', 'active')`;
      }
      await seedEvents(tx);
      await seedParticipations(tx);
      await seedDocuments(tx);
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.document_signatures WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.documents WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it.each([
    ["the current event", ids.current],
    ["the annual path", null],
  ])("lists a participant's past event and annual resources from %s", async (_label, currentEventId) => {
    const rows = await listMemberPastResources(ids.org, ids.member, { year: YEAR, currentEventId });
    expect(rows.map(({ name, year, eventName }) => ({ name, year, eventName }))).toEqual([
      { name: "Annual handbook", year: YEAR - 1, eventName: null },
      { name: "Main guide", year: YEAR - 1, eventName: "Main burn" },
      { name: "Spring map", year: YEAR - 1, eventName: "Spring burn" },
      { name: "Legacy plan", year: YEAR - 3, eventName: "Legacy burn" },
    ]);
  });

  it("bounds the past list by the current event's camp year, not the start year a request carries", async () => {
    // An eventId-only request resolves the bridge event's start year (YEAR + 1). Its camp year is
    // YEAR, so the YEAR events and the YEAR annual resource are its own year, not past.
    const rows = await listMemberPastResources(ids.org, ids.member, { year: YEAR + 1, currentEventId: ids.bridge });
    expect(names(rows)).toEqual(["Annual handbook", "Main guide", "Spring map", "Legacy plan"]);
  });

  it("gives a non-participant and a declined participant only the earlier annual resources", async () => {
    for (const profileId of [ids.outsider, ids.declined]) {
      const rows = await listMemberPastResources(ids.org, profileId, { year: YEAR, currentEventId: ids.current });
      expect(names(rows)).toEqual(["Annual handbook"]);
    }
  });

  it("returns the event names on the v1 page's past groups", async () => {
    const page = await memberDocumentPage(ids.org, ids.member, YEAR, ids.current);
    expect(page.pastYearGroups.map((group) => group.year)).toEqual([YEAR - 1, YEAR - 3]);
    expect(page.pastYearGroups[0]?.documents.map((doc) => doc.eventName)).toEqual([null, "Main burn", "Spring burn"]);
    expect(page.pastYearGroups[0]?.documents.map((doc) => doc.eventId)).toEqual([null, ids.main, ids.spring]);
    expect(page.pastYearGroups[0]?.documents.every((doc) => doc.htmlContent === null)).toBe(true);
  });

  it("carries a content-only past resource's rendered body, so it can be opened", async () => {
    const id = randomUUID();
    const content = {
      title: "Spring rules",
      sections: [{ id: "s1", heading: "Quiet hours", body: "<p>Lights out at two.</p>", format: "html" }],
    };
    await sql()`INSERT INTO public.documents
      (id, org_id, name, document_type, year, event_id, content, is_active, published_at)
      VALUES (${id}, ${ids.org}, 'Spring rules', 'resource', ${YEAR - 1}, ${ids.spring}, ${sql().json(content)}, true, now())`;
    try {
      const rows = await listMemberPastResources(ids.org, ids.member, { year: YEAR, currentEventId: ids.current });
      expect(rows.find((row) => row.id === id)).toMatchObject({ filePath: null, content, eventId: ids.spring });
      const page = await memberDocumentPage(ids.org, ids.member, YEAR, ids.current);
      const shown = page.pastYearGroups.flatMap((group) => group.documents).find((doc) => doc.id === id);
      expect(shown?.eventId).toBe(ids.spring);
      expect(shown?.htmlContent).toContain("Lights out at two.");
    } finally {
      await sql()`DELETE FROM public.documents WHERE id = ${id}`;
    }
  });

  it("downloads an archived event's resource for a participant and refuses everyone else", async () => {
    const filePath = pathOf(DOCS.mainGuide.id);
    await expect(
      sourceDocumentDownloadUrl({ orgId: ids.org, filePath, admin: false, profileId: ids.member }),
    ).resolves.toEqual({ url: `https://dl/documents/${filePath}` });
    for (const profileId of [ids.outsider, ids.declined]) {
      await expect(
        sourceDocumentDownloadUrl({ orgId: ids.org, filePath, admin: false, profileId }),
      ).rejects.toBeInstanceOf(DocumentOperationError);
    }
  });

  it("refuses a draft event's resource download even to a participant", async () => {
    await expect(
      sourceDocumentDownloadUrl({
        orgId: ids.org,
        filePath: pathOf(DOCS.draftNotes.id),
        admin: false,
        profileId: ids.member,
      }),
    ).rejects.toBeInstanceOf(DocumentOperationError);
  });

  it("still refuses signing an archived event's document", async () => {
    const result = await signMemberDocument({
      orgId: ids.org,
      profileId: ids.member,
      documentId: DOCS.mainGuide.id,
      renderedEventId: ids.main,
    });
    expect(result).toMatchObject({ ok: false, code: "not_found" });
  });
});
