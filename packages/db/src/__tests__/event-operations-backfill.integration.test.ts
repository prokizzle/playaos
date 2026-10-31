// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { backfillEventOperations } from "../../../../scripts/backfill-event-operations";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_OPERATIONS_BACKFILL_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_OPERATIONS_BACKFILL_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const ids = {
  org: randomUUID(),
  user: randomUUID(),
  secondaryUser: randomUUID(),
  pendingUser: randomUUID(),
  burnEvent: randomUUID(),
  regionalEvent: randomUUID(),
  annualApplication: randomUUID(),
  regionalApplication: randomUUID(),
  missingEventApplication: randomUUID(),
  document: randomUUID(),
  resource: randomUUID(),
  signature: randomUUID(),
  regionalSignature: randomUUID(),
  resourceSignature: randomUUID(),
  annualOnlyDocument: randomUUID(),
  regionalOnlyDocument: randomUUID(),
  collisionDocument: randomUUID(),
  policyDocument: randomUUID(),
  incompleteDocument: randomUUID(),
  collisionEventSignature: randomUUID(),
  collisionStandaloneSignature: randomUUID(),
  policySignature: randomUUID(),
  incompleteSignature: randomUUID(),
  sharedDeletedSignerSignature: randomUUID(),
  sharedReusableDeletedSignature: randomUUID(),
  guardedApplication: randomUUID(),
  guardedApplicationSignature: randomUUID(),
  alreadyScopedGuardedApplication: randomUUID(),
  alreadyScopedGuardedSignature: randomUUID(),
  team: randomUUID(),
  eventDate: randomUUID(),
  duesDate: randomUUID(),
  submissionKey: randomUUID(),
  mismatchedSubmissionKey: randomUUID(),
};
const year = 2037;

describe.skipIf(!client)("event operations backfill", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.account_deletions WHERE supabase_user_id = ${ids.pendingUser}`;
      await tx`DELETE FROM public.event_migration_mappings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.document_signatures WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.public_application_submission_receipts WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.documents WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.admin_teams WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.important_dates WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.user}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.pendingUser}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.secondaryUser}`;
    });
    await client.end();
  });

  it("maps annual records through camp-year provenance and preserves regional and signed data on retries", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${ids.org}, 'Operations Fixture', ${`operations-${ids.org}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES (${ids.user}, ${`operations-${ids.user}@events.invalid`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES (${ids.secondaryUser}, ${`operations-${ids.secondaryUser}@events.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES (${ids.user}, ${ids.org}, ${ids.user}, ${ids.user.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES (${ids.secondaryUser}, ${ids.org}, ${ids.secondaryUser}, ${ids.secondaryUser.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status)
        VALUES (${ids.burnEvent}, ${ids.org}, 'burning-man-2037', 'Burning Man 2037', 'draft')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status)
        VALUES (${ids.regionalEvent}, ${ids.org}, 'love-burn-2037', 'Love Burn 2037', 'draft')`;
      await tx`INSERT INTO public.event_migration_mappings (
          source_table, source_key, org_id, target_table, target_event_id, status, blocking_reason, source_fingerprint
        ) VALUES ('camp_years', ${String(year)}, ${ids.org}, 'events', ${ids.burnEvent}, 'unresolved', 'fixture lifecycle blocker', 'fixture')`;
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, decision)
        VALUES (${ids.annualApplication}, ${ids.org}, ${ids.user}, ${year}, 'approved')`;
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, event_id, decision)
        VALUES (${ids.regionalApplication}, ${ids.org}, ${ids.user}, ${year}, ${ids.regionalEvent}, 'waitlisted')`;
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, decision)
        VALUES (${ids.missingEventApplication}, ${ids.org}, ${ids.user}, ${year + 1}, NULL)`;
      await tx`INSERT INTO public.public_application_submission_receipts (
        org_id, submission_key, application_id, accepted_year, payload_hash
      ) VALUES
        (${ids.org}, ${ids.submissionKey}, ${ids.annualApplication}, ${year}, 'stable-payload-hash'),
        (${ids.org}, ${ids.mismatchedSubmissionKey}, ${ids.regionalApplication}, ${year + 1}, 'mismatched-year')`;
      await tx`INSERT INTO public.documents (id, org_id, name, document_type, year, content, version)
        VALUES
          (${ids.document}, ${ids.org}, 'Annual waiver', 'waiver', ${year}, '{"text":"signed text"}', 4),
          (${ids.annualOnlyDocument}, ${ids.org}, 'Annual form', 'required', ${year}, '{"text":"annual only"}', 1),
          (${ids.regionalOnlyDocument}, ${ids.org}, 'Regional form', 'waiver', ${year}, '{"text":"regional only"}', 1),
          (${ids.collisionDocument}, ${ids.org}, 'Signature collision form', 'waiver', ${year}, '{"text":"collision"}', 1),
          (${ids.policyDocument}, ${ids.org}, 'Policy', 'policy', ${year}, '{"text":"reusable policy"}', 1),
          (${ids.incompleteDocument}, ${ids.org}, 'Unmapped application form', 'waiver', ${year}, '{"text":"unknown provenance"}', 1),
          (${ids.resource}, ${ids.org}, 'Reusable guide', 'resource', ${year}, '{"text":"guide"}', 2)`;
      await tx`INSERT INTO public.document_signatures (
        id, org_id, document_id, application_id, user_id, signed_content, signed_pdf_path,
        documenso_document_id, signer_name, signature_type
      ) VALUES (
        ${ids.signature}, ${ids.org}, ${ids.document}, ${ids.annualApplication}, ${ids.user},
        '{"version":4,"answer":"accepted"}', 'signed/annual-waiver.pdf', 'provider-document-1',
        'Fixture Signer', 'checkbox'
      )`;
      await tx`INSERT INTO public.document_signatures (id, org_id, document_id, application_id, user_id, signed_content, signature_type)
        VALUES
          (${ids.regionalSignature}, ${ids.org}, ${ids.document}, ${ids.regionalApplication}, ${ids.user}, '{"accepted":true}', 'checkbox'),
          (${randomUUID()}, ${ids.org}, ${ids.regionalOnlyDocument}, ${ids.regionalApplication}, ${ids.user}, '{"accepted":true}', 'checkbox'),
          (${ids.collisionEventSignature}, ${ids.org}, ${ids.collisionDocument}, ${ids.regionalApplication}, ${ids.user}, '{"accepted":true}', 'checkbox'),
          (${ids.collisionStandaloneSignature}, ${ids.org}, ${ids.collisionDocument}, NULL, ${ids.user}, '{"accepted":true}', 'checkbox'),
          (${ids.policySignature}, ${ids.org}, ${ids.policyDocument}, ${ids.regionalApplication}, ${ids.user}, '{"accepted":true}', 'checkbox'),
          (${ids.incompleteSignature}, ${ids.org}, ${ids.incompleteDocument}, ${ids.missingEventApplication}, ${ids.user}, '{"accepted":true}', 'checkbox'),
          (${ids.resourceSignature}, ${ids.org}, ${ids.resource}, NULL, ${ids.user}, '{"accepted":true}', 'checkbox')`;
      await tx`INSERT INTO public.admin_teams (id, org_id, name, year) VALUES (${ids.team}, ${ids.org}, 'Build Team', ${year})`;
      await tx`INSERT INTO public.important_dates (id, org_id, title, date, category, year, slug, is_system)
        VALUES
          (${ids.eventDate}, ${ids.org}, 'Burn Week', '2037-08-30', 'event', ${year}, 'burn_week', true),
          (${ids.duesDate}, ${ids.org}, 'Annual dues', '2037-02-01', 'dues', ${year}, 'dues', false)`;
    });

    const dryRun = await backfillEventOperations(client, false);
    expect(dryRun).toMatchObject({
      applications: { mapped: 2, unresolved: 1, excluded: 0 },
      documents: { mapped: 3, unresolved: 1, excluded: 3 },
      admin_teams: { mapped: 1, unresolved: 0, excluded: 0 },
      important_dates: { mapped: 1, unresolved: 0, excluded: 1 },
      public_application_submission_receipts: { mapped: 1, unresolved: 1, excluded: 0 },
      document_signatures: { mapped: 5, unresolved: 2, excluded: 1 },
    });
    expect(await client`SELECT event_id FROM public.applications WHERE id = ${ids.annualApplication}`).toEqual([
      { event_id: null },
    ]);

    await backfillEventOperations(client, true);
    const secondRun = await backfillEventOperations(client, true);
    expect(secondRun).toEqual(dryRun);

    expect(
      await client`SELECT id, event_id FROM public.applications WHERE id IN (${ids.annualApplication}, ${ids.regionalApplication}) ORDER BY id`,
    ).toEqual(
      expect.arrayContaining([
        { id: ids.annualApplication, event_id: ids.burnEvent },
        { id: ids.regionalApplication, event_id: ids.regionalEvent },
      ]),
    );
    expect(
      await client`SELECT event_id, application_id, payload_hash FROM public.public_application_submission_receipts WHERE submission_key = ${ids.submissionKey}`,
    ).toEqual([
      { event_id: ids.burnEvent, application_id: ids.annualApplication, payload_hash: "stable-payload-hash" },
    ]);
    expect(
      await client`SELECT event_id FROM public.public_application_submission_receipts WHERE submission_key = ${ids.mismatchedSubmissionKey}`,
    ).toEqual([{ event_id: null }]);
    expect(
      await client`SELECT event_id, signed_content, signed_pdf_path, documenso_document_id FROM public.document_signatures WHERE id = ${ids.signature}`,
    ).toEqual([
      {
        event_id: ids.burnEvent,
        signed_content: { version: 4, answer: "accepted" },
        signed_pdf_path: "signed/annual-waiver.pdf",
        documenso_document_id: "provider-document-1",
      },
    ]);
    expect(await client`SELECT event_id FROM public.documents WHERE id = ${ids.resource}`).toEqual([
      { event_id: null },
    ]);
    expect(await client`SELECT event_id FROM public.documents WHERE id = ${ids.document}`).toEqual([
      { event_id: null },
    ]);
    expect(await client`SELECT event_id FROM public.documents WHERE id = ${ids.regionalOnlyDocument}`).toEqual([
      { event_id: ids.regionalEvent },
    ]);
    expect(await client`SELECT event_id FROM public.documents WHERE id = ${ids.collisionDocument}`).toEqual([
      { event_id: ids.regionalEvent },
    ]);
    expect(
      await client`SELECT event_id FROM public.documents WHERE id IN (${ids.policyDocument}, ${ids.incompleteDocument}) ORDER BY id`,
    ).toEqual([{ event_id: null }, { event_id: null }]);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'documents' AND org_id = ${ids.org} AND source_key = ${ids.incompleteDocument}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "document_signature_event_provenance_incomplete" }]);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'document_signatures' AND org_id = ${ids.org} AND source_key = ${ids.incompleteSignature}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "signature_parent_event_mapping_missing" }]);
    expect(
      await client`SELECT event_id FROM public.document_signatures WHERE id = ${ids.collisionStandaloneSignature}`,
    ).toEqual([{ event_id: null }]);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'document_signatures' AND org_id = ${ids.org} AND source_key = ${ids.collisionStandaloneSignature}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "signature_target_unique_conflict" }]);
    expect(await client`SELECT event_id FROM public.document_signatures WHERE id = ${ids.regionalSignature}`).toEqual([
      { event_id: ids.regionalEvent },
    ]);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'document_signatures' AND org_id = ${ids.org} AND source_key = ${ids.resourceSignature}`,
    ).toEqual([{ status: "excluded", blocking_reason: "signature_on_reusable_organization_document" }]);
    expect(await client`SELECT event_id FROM public.important_dates WHERE id = ${ids.duesDate}`).toEqual([
      { event_id: null },
    ]);
    await client`UPDATE public.admin_teams SET event_id = ${ids.regionalEvent} WHERE id = ${ids.team}`;
    await expect(backfillEventOperations(client, true)).rejects.toThrow(
      `Target event changed after mapping: admin_teams/${ids.org}/${ids.team}`,
    );
    await client`UPDATE public.admin_teams SET event_id = ${ids.burnEvent} WHERE id = ${ids.team}`;
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'applications' AND org_id = ${ids.org} AND source_key = ${ids.missingEventApplication}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "camp_year_event_mapping_missing_or_unresolved" }]);
  });

  it("allows verified deletion scrubs and gives completed tombstones a terminal disposition", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    const applicationId = randomUUID();
    const documentId = randomUUID();
    const signatureId = randomUUID();
    const receiptKey = randomUUID();
    await client.begin(async (tx) => {
      await tx`INSERT INTO auth.users (id, email) VALUES (${ids.pendingUser}, ${`pending-${ids.pendingUser}@events.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES (${ids.pendingUser}, ${ids.org}, ${ids.pendingUser}, ${ids.pendingUser.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, event_id, decision)
        VALUES (${applicationId}, ${ids.org}, ${ids.pendingUser}, ${year}, ${ids.burnEvent}, 'approved')`;
      await tx`INSERT INTO public.public_application_submission_receipts (
        org_id, submission_key, application_id, accepted_year, payload_hash, event_id
      ) VALUES (${ids.org}, ${receiptKey}, ${applicationId}, ${year}, 'pending-delete-receipt', ${ids.burnEvent})`;
      await tx`INSERT INTO public.documents (id, org_id, name, document_type, year, content, version)
        VALUES (${documentId}, ${ids.org}, 'Pending deletion waiver', 'waiver', ${year}, '{"text":"pending"}', 1)`;
      await tx`INSERT INTO public.document_signatures (
        id, org_id, document_id, application_id, user_id, event_id, signed_content, signature_type
      ) VALUES (${signatureId}, ${ids.org}, ${documentId}, ${applicationId}, ${ids.pendingUser}, ${ids.burnEvent}, '{"accepted":true}', 'checkbox')`;
      await tx`INSERT INTO public.document_signatures (
        id, org_id, document_id, user_id, signed_content, signature_type
      ) VALUES (${ids.sharedDeletedSignerSignature}, ${ids.org}, ${ids.regionalOnlyDocument}, ${ids.pendingUser},
        '{"accepted":true}', 'checkbox')`;
      await tx`INSERT INTO public.document_signatures (
        id, org_id, document_id, user_id, signed_content, signature_type
      ) VALUES (${ids.sharedReusableDeletedSignature}, ${ids.org}, ${ids.document}, ${ids.pendingUser},
        '{"accepted":true}', 'checkbox')`;
    });

    await backfillEventOperations(client, true);
    expect(await client`SELECT event_id FROM public.applications WHERE id = ${applicationId}`).toEqual([
      { event_id: ids.burnEvent },
    ]);
    expect(await client`SELECT event_id FROM public.documents WHERE id = ${documentId}`).toEqual([
      { event_id: ids.burnEvent },
    ]);
    expect(await client`SELECT event_id FROM public.document_signatures WHERE id = ${signatureId}`).toEqual([
      { event_id: ids.burnEvent },
    ]);
    expect(
      await client`SELECT source_table, status FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_key IN (${applicationId}, ${documentId}, ${signatureId}, ${receiptKey})
        ORDER BY source_table`,
    ).toEqual([
      { source_table: "applications", status: "mapped" },
      { source_table: "document_signatures", status: "mapped" },
      { source_table: "documents", status: "mapped" },
      { source_table: "public_application_submission_receipts", status: "mapped" },
    ]);
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, event_id, decision)
        VALUES (${ids.alreadyScopedGuardedApplication}, ${ids.org}, ${ids.secondaryUser}, ${year}, ${ids.regionalEvent}, 'approved')`;
      await tx`INSERT INTO public.document_signatures (
        id, org_id, document_id, application_id, user_id, signed_content, signature_type
      ) VALUES (${ids.alreadyScopedGuardedSignature}, ${ids.org}, ${ids.collisionDocument},
        ${ids.alreadyScopedGuardedApplication}, ${ids.pendingUser}, '{"accepted":true}', 'checkbox')`;
    });
    await backfillEventOperations(client, true);
    expect(
      await client`SELECT status FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'documents' AND source_key = ${ids.document}`,
    ).toEqual([{ status: "excluded" }]);
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'documents' AND source_key = ${ids.document}`,
    ).toEqual([{ blocking_reason: "document_reused_across_events" }]);
    expect(
      await client`SELECT status FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'applications'
          AND source_key = ${ids.alreadyScopedGuardedApplication}`,
    ).toEqual([{ status: "mapped" }]);
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, decision)
        VALUES (${ids.guardedApplication}, ${ids.org}, ${ids.secondaryUser}, ${year}, 'approved')`;
      await tx`INSERT INTO public.document_signatures (
        id, org_id, document_id, application_id, user_id, signed_content, signature_type
      ) VALUES (${ids.guardedApplicationSignature}, ${ids.org}, ${ids.annualOnlyDocument},
        ${ids.guardedApplication}, ${ids.pendingUser}, '{"accepted":true}', 'checkbox')`;
    });
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.account_deletions (supabase_user_id, profile_ids)
        VALUES (${ids.pendingUser}, ARRAY[${ids.pendingUser}]::uuid[])`;
      await tx`SELECT set_config('playaos.deleting_account', ${ids.pendingUser}, true)`;
      await tx`UPDATE public.applications SET why_join = NULL, custom_fields = '{}'::jsonb
        WHERE id = ${applicationId} AND org_id = ${ids.org}`;
      await tx`UPDATE public.account_deletions SET status = 'completed' WHERE supabase_user_id = ${ids.pendingUser}`;
    });
    await backfillEventOperations(client, true);
    expect(
      await client`SELECT source_table, status FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_key IN (${applicationId}, ${documentId}, ${signatureId}, ${receiptKey})
        ORDER BY source_table`,
    ).toEqual([
      { source_table: "applications", status: "excluded" },
      { source_table: "document_signatures", status: "excluded" },
      { source_table: "documents", status: "excluded" },
      { source_table: "public_application_submission_receipts", status: "excluded" },
    ]);
    expect(
      await client`SELECT source_table, target_event_id FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_key IN (${applicationId}, ${documentId}, ${signatureId}, ${receiptKey})
          AND status = 'excluded' ORDER BY source_table`,
    ).toEqual([
      { source_table: "applications", target_event_id: null },
      { source_table: "document_signatures", target_event_id: null },
      { source_table: "documents", target_event_id: null },
      { source_table: "public_application_submission_receipts", target_event_id: null },
    ]);
    expect(await client`SELECT event_id FROM public.applications WHERE id = ${ids.guardedApplication}`).toEqual([
      { event_id: null },
    ]);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'applications' AND source_key = ${ids.guardedApplication}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "application_has_account_deletion_guarded_signature" }]);
    expect(
      await client`SELECT status FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'applications'
          AND source_key = ${ids.alreadyScopedGuardedApplication}`,
    ).toEqual([{ status: "mapped" }]);
    expect(await client`SELECT event_id FROM public.applications WHERE id = ${applicationId}`).toEqual([
      { event_id: ids.burnEvent },
    ]);
    expect(
      await client`SELECT event_id FROM public.public_application_submission_receipts
      WHERE submission_key = ${receiptKey}`,
    ).toEqual([{ event_id: ids.burnEvent }]);
    expect(await client`SELECT event_id FROM public.documents WHERE id = ${ids.regionalOnlyDocument}`).toEqual([
      { event_id: ids.regionalEvent },
    ]);
    expect(
      await client`SELECT status FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'documents' AND source_key = ${ids.regionalOnlyDocument}`,
    ).toEqual([{ status: "mapped" }]);
    await backfillEventOperations(client, true);
  });
});
