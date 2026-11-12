/**
 * playa-0i3qp.11.106: a signature owned through an event participation, against the local stack.
 *
 * `document_signatures.participation_id` carries a foreign key on (org_id, event_id,
 * participation_id, user_id) to the participation's (org_id, event_id, id, profile_id). The
 * `sync_document_signature_event_id` trigger derives the event (document, else application, else
 * participation) and the signer. These tests pin the constraints, the derivation, the cascade, that
 * neither the participation's member nor the signature's signer can drift after the write, and that
 * the browser role still cannot write signatures (no INSERT policy).
 *
 * Run via `pnpm test:rls`, or with a local stack up:
 *   pnpm --filter @playa-os/db exec vitest run src/__tests__/participation-signatures.integration.test.ts
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { buildRlsToken, createRlsClient } from "../rls";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const YEAR = 2051;

function errorChain(err: unknown): string {
  const chain: string[] = [];
  for (let e: unknown = err; e instanceof Error; e = (e as { cause?: unknown }).cause) {
    chain.push(e.message, String((e as { constraint_name?: unknown }).constraint_name ?? ""));
  }
  return chain.join(" | ");
}

/** The error a write raises; fails the test when it succeeds. */
async function rejection(write: () => Promise<unknown>): Promise<string> {
  try {
    await write();
  } catch (err) {
    return errorChain(err);
  }
  throw new Error("expected the write to be rejected, but it succeeded");
}

describe.skipIf(!hasRls)("signatures owned by an event participation (playa-0i3qp.11.106)", () => {
  const ids = {
    org: randomUUID(),
    member: randomUUID(),
    other: randomUUID(),
    deleted: randomUUID(),
    eventA: randomUUID(),
    eventB: randomUUID(),
    eventC: randomUUID(),
    partA: randomUUID(),
    partB: randomUUID(),
    otherPartA: randomUUID(),
    deletedPartA: randomUUID(),
    application: randomUUID(),
    shared: randomUUID(),
    eventBDoc: randomUUID(),
    applicationDoc: randomUUID(),
  };
  const supabaseUserId = randomUUID();
  const rls = createRlsClient(process.env.DATABASE_URL_RLS ?? "");

  const insertSignature = (cols: { document: string; participation?: string; user?: string; application?: string }) =>
    dbAdmin.execute<{ id: string; event_id: string | null; user_id: string | null }>(sql`
      INSERT INTO document_signatures (org_id, document_id, participation_id, user_id, application_id, signer_name)
      VALUES (${ids.org}, ${cols.document}, ${cols.participation ?? null}, ${cols.user ?? null},
        ${cols.application ?? null}, 'Signer')
      RETURNING id, event_id, user_id
    `);

  beforeAll(async () => {
    await dbAdmin.execute(
      sql`INSERT INTO auth.users (id, email) VALUES (${supabaseUserId}, ${`p+${ids.org}@example.com`})`,
    );
    await dbAdmin.execute(sql`INSERT INTO organizations (id, name, slug)
      VALUES (${ids.org}, 'Participation signatures', ${`participation-signatures-${ids.org}`})`);
    await dbAdmin.execute(sql`INSERT INTO profiles (id, org_id, referral_code, role, status, supabase_user_id) VALUES
      (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active', ${supabaseUserId}),
      (${ids.other}, ${ids.org}, ${ids.other.slice(0, 12)}, 'member', 'active', NULL),
      (${ids.deleted}, ${ids.org}, ${ids.deleted.slice(0, 12)}, 'member', 'active', NULL)`);
    await dbAdmin.execute(sql`INSERT INTO events (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
      (${ids.eventA}, ${ids.org}, ${`a-${ids.eventA}`}, 'Event A', 'published', ${`${YEAR}-05-01`}, ${`${YEAR}-05-05`}, 'UTC', now()),
      (${ids.eventB}, ${ids.org}, ${`b-${ids.eventB}`}, 'Event B', 'published', ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now()),
      (${ids.eventC}, ${ids.org}, ${`c-${ids.eventC}`}, 'Event C', 'published', ${`${YEAR}-10-01`}, ${`${YEAR}-10-03`}, 'UTC', now())`);
    await dbAdmin.execute(sql`INSERT INTO event_participations (id, org_id, event_id, profile_id, status) VALUES
      (${ids.partA}, ${ids.org}, ${ids.eventA}, ${ids.member}, 'confirmed'),
      (${ids.partB}, ${ids.org}, ${ids.eventB}, ${ids.member}, 'confirmed'),
      (${ids.otherPartA}, ${ids.org}, ${ids.eventA}, ${ids.other}, 'confirmed'),
      (${ids.deletedPartA}, ${ids.org}, ${ids.eventA}, ${ids.deleted}, 'confirmed')`);
    await dbAdmin.execute(sql`INSERT INTO applications (id, org_id, event_id, year, user_id, status)
      VALUES (${ids.application}, ${ids.org}, ${ids.eventA}, ${YEAR}, ${ids.other}, 'approved')`);
    await dbAdmin.execute(sql`INSERT INTO documents
      (id, org_id, event_id, name, document_type, year, is_active, published_at, requires_esignature) VALUES
      (${ids.shared}, ${ids.org}, NULL, 'Shared waiver', 'waiver', ${YEAR}, true, now(), true),
      (${ids.eventBDoc}, ${ids.org}, ${ids.eventB}, 'Event B waiver', 'waiver', ${YEAR}, true, now(), true),
      (${ids.applicationDoc}, ${ids.org}, NULL, 'Shared release', 'required', ${YEAR}, true, now(), true)`);
  });

  afterAll(async () => {
    await dbAdmin.execute(sql`DELETE FROM document_signatures WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM documents WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM applications WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM event_participations WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM events WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${supabaseUserId}`);
  });

  it("references the participation key by name, in the foreign key's column order", async () => {
    const rows = await dbAdmin.execute<{
      fk_cols: string[];
      ref_cols: string[];
      ref_name: string;
      ref_key_cols: string[];
    }>(sql`
      SELECT
        (SELECT array_agg(a.attname ORDER BY k.ord) FROM unnest(fk.conkey) WITH ORDINALITY k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = fk.conrelid AND a.attnum = k.attnum) AS fk_cols,
        (SELECT array_agg(a.attname ORDER BY k.ord) FROM unnest(fk.confkey) WITH ORDINALITY k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = fk.confrelid AND a.attnum = k.attnum) AS ref_cols,
        uq.conname AS ref_name,
        (SELECT array_agg(a.attname ORDER BY k.ord) FROM unnest(uq.conkey) WITH ORDINALITY k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = uq.conrelid AND a.attnum = k.attnum) AS ref_key_cols
      FROM pg_constraint fk
      JOIN pg_constraint uq ON uq.conindid = fk.conindid AND uq.contype = 'u'
      WHERE fk.conname = 'document_signatures_participation_owner_fkey'
        AND fk.conrelid = 'public.document_signatures'::regclass
    `);
    expect(rows[0]).toEqual({
      fk_cols: ["org_id", "event_id", "participation_id", "user_id"],
      ref_cols: ["org_id", "event_id", "id", "profile_id"],
      ref_name: "event_participations_org_event_id_profile_key",
      ref_key_cols: ["org_id", "event_id", "id", "profile_id"],
    });
  });

  it("fills the event and signer from the participation", async () => {
    const [row] = await insertSignature({ document: ids.shared, participation: ids.partA });
    expect(row).toMatchObject({ event_id: ids.eventA, user_id: ids.member });
  });

  it("rejects a second signature of the same document for the same participation", async () => {
    const error = await rejection(() => insertSignature({ document: ids.shared, participation: ids.partA }));
    // The event-wide (org, event, document, user) key fires first; the participation key backs it.
    expect(error).toMatch(/document_signatures_(event_doc_user|participation_doc)_uq/);
  });

  it("rejects a participation of another event than the signature's", async () => {
    // Event B's own document takes event B; event A's participation cannot own it.
    const error = await rejection(() => insertSignature({ document: ids.eventBDoc, participation: ids.partA }));
    expect(error).toContain("signature document and owner belong to different events");
  });

  it("rejects naming another member as the signer of a participation", async () => {
    const error = await rejection(() =>
      insertSignature({ document: ids.applicationDoc, participation: ids.partA, user: ids.other }),
    );
    expect(error).toContain("signature signer must be the participation's member");
  });

  it("rejects an application and a participation on one signature", async () => {
    const error = await rejection(() =>
      insertSignature({ document: ids.applicationDoc, participation: ids.otherPartA, application: ids.application }),
    );
    expect(error).toContain("document_signatures_single_owner_parent_check");
  });

  it("refuses both an application signature and a participation signature by one member for one event document", async () => {
    await insertSignature({ document: ids.applicationDoc, user: ids.other, application: ids.application });
    const error = await rejection(() =>
      insertSignature({ document: ids.applicationDoc, participation: ids.otherPartA }),
    );
    expect(error).toContain("document_signatures_event_doc_user_uq");
  });

  it("refuses moving a signed participation to another member or event", async () => {
    await insertSignature({ document: ids.eventBDoc, participation: ids.partB });
    const toMember = await rejection(() =>
      dbAdmin.execute(sql`UPDATE event_participations SET profile_id = ${ids.other} WHERE id = ${ids.partB}`),
    );
    expect(toMember).toContain("document_signatures_participation_owner_fkey");
    const toEvent = await rejection(() =>
      dbAdmin.execute(sql`UPDATE event_participations SET event_id = ${ids.eventC} WHERE id = ${ids.partB}`),
    );
    expect(toEvent).toContain("document_signatures_participation_owner_fkey");
  });

  it("refuses rewriting a participation signature's signer", async () => {
    const error = await rejection(() =>
      dbAdmin.execute(sql`UPDATE document_signatures SET user_id = ${ids.other}
        WHERE participation_id = ${ids.partA} AND document_id = ${ids.shared}`),
    );
    expect(error).toContain("signature signer must be the participation's member");
  });

  it("re-checks participation signatures when their document moves to another event", async () => {
    const error = await rejection(() =>
      dbAdmin.execute(sql`UPDATE documents SET event_id = ${ids.eventB} WHERE id = ${ids.shared}`),
    );
    expect(error).toContain("signature document and owner belong to different events");
  });

  it("deletes a participation's signatures with its member's profile", async () => {
    await insertSignature({ document: ids.shared, participation: ids.deletedPartA });
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE id = ${ids.deleted}`);
    const left = await dbAdmin.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM document_signatures WHERE participation_id = ${ids.deletedPartA}`);
    expect(left[0]?.n).toBe(0);
  });

  it("does not let the browser role insert a signature", async () => {
    const token = buildRlsToken({ supabaseUserId, orgId: ids.org });
    const error = await rejection(() =>
      rls.rls(token, (tx) =>
        tx.execute(sql`INSERT INTO document_signatures (org_id, document_id, participation_id, signer_name)
          VALUES (${ids.org}, ${ids.applicationDoc}, ${ids.partA}, 'Browser')`),
      ),
    );
    expect(error).toMatch(/row-level security|permission denied/);
  });
});
