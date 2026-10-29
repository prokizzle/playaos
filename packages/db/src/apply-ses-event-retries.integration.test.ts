/**
 * Integration test: apply_ses_event → email_retries registry (PLA-936).
 *
 * Verifies the SES-event RPC propagates delivery outcomes into the retry registry:
 *   - hard bounce  → matching in-flight retry marked hard_bounced
 *   - complaint    → matching in-flight retry marked complained
 *   - soft bounce  → existing retry rescheduled (pending, transient, future next_retry_at)
 *   - correlation by recipient+org (case-insensitive) when the row carries no email_log_id
 *
 * Requires REQUIRE_RLS_TESTS and DATABASE_URL pointing at an isolated local Supabase instance
 * (`supabase start && supabase db reset --local`). Skips cleanly when DATABASE_URL is
 * absent so the regular CI unit-test job is unaffected.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { dbAdmin } from "./client";

const hasDb = !!process.env.DATABASE_URL && !!process.env.REQUIRE_RLS_TESTS;

const TEST_ORG_SLUG = "org-integration-test-ses-retries-pla936";

describe.skipIf(!hasDb)("apply_ses_event → email_retries registry (integration)", () => {
  let testOrgId: string;

  async function seedEmailLog(messageId: string): Promise<string> {
    const rows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO email_logs (org_id, email_type, subject, ses_message_id, status)
      VALUES (${testOrgId}, 'welcome', 'Integration', ${messageId}, 'sent')
      RETURNING id
    `);
    return rows[0].id;
  }

  async function seedRetry(opts: { recipient: string; emailLogId?: string | null; status?: string }): Promise<string> {
    const rows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO email_retries
        (org_id, recipient_address, email_log_id, status, retry_count, subject, html, email_type, next_retry_at)
      VALUES (
        ${testOrgId}, ${opts.recipient}, ${opts.emailLogId ?? null}::uuid,
        ${opts.status ?? "pending"}::email_retry_status, 0, 'Integration', '<p>x</p>', 'welcome', now()
      )
      RETURNING id
    `);
    return rows[0].id;
  }

  async function getRetry(
    id: string,
  ): Promise<{ status: string; failure_class: string | null; next_retry_at: string }> {
    const rows = await dbAdmin.execute<{ status: string; failure_class: string | null; next_retry_at: string }>(sql`
      SELECT status, failure_class, next_retry_at FROM email_retries WHERE id = ${id}
    `);
    return rows[0];
  }

  async function applySesEvent(opts: {
    messageId: string;
    status: string;
    priority: number;
    suppress: boolean;
    recipients: string[];
    deliveredAt?: string | null;
    bouncedAt?: string | null;
    complainedAt?: string | null;
    bounceType?: string | null;
  }): Promise<boolean> {
    const rows = await dbAdmin.execute<{ matched: boolean }>(sql`
      SELECT public.apply_ses_event(
        ${opts.messageId}::text,
        ${opts.status}::text,
        ${opts.priority}::int,
        ${opts.deliveredAt ?? null}::timestamptz,
        ${opts.bouncedAt ?? null}::timestamptz,
        ${opts.complainedAt ?? null}::timestamptz,
        ${opts.bounceType ?? null}::text,
        ${opts.suppress}::boolean,
        ARRAY[${sql.join(
          opts.recipients.map((recipient) => sql`${recipient}`),
          sql`, `,
        )}]::text[]
      ) AS matched
    `);
    return rows[0]?.matched === true;
  }

  beforeAll(async () => {
    const rows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES ('Integration Test — SES Retries (PLA-936)', ${TEST_ORG_SLUG})
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    testOrgId = rows[0].id;
  });

  beforeEach(async () => {
    await dbAdmin.execute(sql`DELETE FROM email_retries WHERE org_id = ${testOrgId}`);
    await dbAdmin.execute(sql`DELETE FROM suppressed_addresses WHERE org_id = ${testOrgId}`);
    await dbAdmin.execute(sql`DELETE FROM email_logs WHERE org_id = ${testOrgId}`);
  });

  afterAll(async () => {
    if (!testOrgId) return;
    await dbAdmin.execute(sql`DELETE FROM email_retries WHERE org_id = ${testOrgId}`);
    await dbAdmin.execute(sql`DELETE FROM suppressed_addresses WHERE org_id = ${testOrgId}`);
    await dbAdmin.execute(sql`DELETE FROM email_logs WHERE org_id = ${testOrgId}`);
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${testOrgId}`);
  });

  it("marks an in-flight retry hard_bounced on a permanent bounce", async () => {
    const messageId = "pla936-hard-1";
    const logId = await seedEmailLog(messageId);
    const retryId = await seedRetry({ recipient: "bounce@example.com", emailLogId: logId });

    const matched = await applySesEvent({
      messageId,
      status: "bounced",
      priority: 5,
      bouncedAt: new Date().toISOString(),
      bounceType: "Permanent",
      suppress: true,
      recipients: ["bounce@example.com"],
    });

    expect(matched).toBe(true);
    expect((await getRetry(retryId)).status).toBe("hard_bounced");
  });

  it("marks an in-flight retry complained on a complaint", async () => {
    const messageId = "pla936-complaint-1";
    const logId = await seedEmailLog(messageId);
    const retryId = await seedRetry({ recipient: "spam@example.com", emailLogId: logId });

    await applySesEvent({
      messageId,
      status: "complained",
      priority: 5,
      complainedAt: new Date().toISOString(),
      suppress: true,
      recipients: ["spam@example.com"],
    });

    expect((await getRetry(retryId)).status).toBe("complained");
  });

  it("reschedules an existing retry on a soft (transient) bounce", async () => {
    const messageId = "pla936-soft-1";
    const logId = await seedEmailLog(messageId);
    const retryId = await seedRetry({ recipient: "soft@example.com", emailLogId: logId });

    await applySesEvent({
      messageId,
      status: "deferred",
      priority: 2,
      bouncedAt: new Date().toISOString(),
      bounceType: "Transient",
      suppress: false,
      recipients: ["soft@example.com"],
    });

    const retry = await getRetry(retryId);
    expect(retry.status).toBe("pending");
    // Soft bounce leaves failure_class unchanged (transient/retryable is represented as NULL,
    // not the 'transient' enum), so the seeded row's NULL is preserved.
    expect(retry.failure_class).toBeNull();
    expect(new Date(retry.next_retry_at).getTime()).toBeGreaterThan(Date.now());
  });

  it("correlates by recipient+org (case-insensitive) when the row has no email_log_id", async () => {
    const messageId = "pla936-corr-1";
    // email_logs row is required for the RPC to resolve v_id/v_org, but the retry row
    // (a consumer-failure enqueue) carries no email_log_id and a differently-cased address.
    await seedEmailLog(messageId);
    const retryId = await seedRetry({ recipient: "Orphan@Example.com", emailLogId: null });

    await applySesEvent({
      messageId,
      status: "bounced",
      priority: 5,
      bouncedAt: new Date().toISOString(),
      bounceType: "Permanent",
      suppress: true,
      recipients: ["orphan@example.com"],
    });

    expect((await getRetry(retryId)).status).toBe("hard_bounced");
  });
});
