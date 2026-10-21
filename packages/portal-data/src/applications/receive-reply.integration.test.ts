// @vitest-environment node

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { readFileSync } from "node:fs";

const configured = vi.hoisted(() => ({ send: vi.fn(), provider: "ses", failure: null as Error | null }));
vi.mock("../email/receiving/sender", () => ({
  getConfiguredReplySender: async () => {
    if (configured.failure) throw configured.failure;
    return {
      provider: {
        name: configured.provider,
        sendEmail: configured.send,
        ...(configured.provider === "resend" ? { idempotencyWindowMs: 86_400_000 } : {}),
      },
      from: "Camp <camp@example.com>",
      fingerprint: "a".repeat(64),
    };
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logWarning: vi.fn() }));

const connection = process.env.REPLY_TEST_DATABASE_URL;
const orgId = "11111111-1111-4111-8111-111111111111";
const appId = "22222222-2222-4222-8222-222222222222";
const emailId = "33333333-3333-4333-8333-333333333333";
const interviewerId = "44444444-4444-4444-8444-444444444444";
const event = {
  type: "email.received",
  data: {
    email_id: emailId,
    from: "test@example.com",
    to: [`reply-${appId}@inbound.example.com`],
    subject: "Fixture",
  },
};

describe.skipIf(!connection)("inbound reply transaction — isolated local PostgreSQL", () => {
  let client: ReturnType<typeof postgres>;
  let receive: typeof import("./receive-reply").receiveApplicationReply;
  let receiveConfigured: typeof import("./receive-reply").receiveConfiguredApplicationReply;
  let forward: typeof import("../email/receiving/forward").forwardApplicationReply;
  beforeAll(async () => {
    if (!connection || !/^postgres(?:ql)?:\/\/[^@]+@127\.0\.0\.1:55439\//.test(connection)) {
      throw new Error("Only the dedicated local reply fixture is allowed");
    }
    process.env.DATABASE_URL = connection;
    process.env.NEXT_PUBLIC_BASE_DOMAIN = "playaos.app";
    process.env.RESEND_INBOUND_DOMAIN = "inbound.example.com";
    process.env.RESEND_API_KEY = "fixture-only";
    client = postgres(connection, { max: 1 });
    // This is an empty, task-owned disposable database, never the shared Supabase stack.
    await client.unsafe(`
      drop function if exists public.pgmq_send(text,jsonb);
      drop table if exists migration_id_map, fixture_failure, fixture_jobs, webhook_logs, application_messages, applications, profiles, organizations;
      create table migration_id_map(org_id uuid, source_table text, source_uuid uuid, target_id uuid);
      create table organizations(id uuid primary key, slug text, settings jsonb default '{}'::jsonb);
      create table profiles(id uuid primary key, org_id uuid, email text, status text default 'active', role text default 'admin');
      create table applications(id uuid primary key, org_id uuid, assigned_interviewer_id uuid);
      create table application_messages(id uuid default gen_random_uuid(), application_id uuid,
        direction text, from_email text, to_email text, subject text, body text, resend_id text,
        sender_user_id uuid, sent_at timestamptz default now(), created_at timestamptz default now(), org_id uuid);
      create table webhook_logs(id uuid default gen_random_uuid(), provider text, event_type text,
        payload jsonb, processed_at timestamptz, processing_status text, error_message text,
        created_at timestamptz default now(), org_id uuid, provider_event_id text,
        unique(provider, provider_event_id),constraint webhook_logs_provider_check check(provider in ('givebutter','calcom','resend','documenso','stripe')));
      create table fixture_jobs(payload jsonb);
      create table fixture_failure(enabled boolean);
      insert into fixture_failure values(false);
      create function public.pgmq_send(text,jsonb) returns bigint language plpgsql as $$
      begin
        if (select enabled from fixture_failure) then raise exception 'fixture queue unavailable'; end if;
        insert into fixture_jobs values($2); return 1;
      end $$;
    `);
    await client.unsafe(
      readFileSync(
        new URL("../../../../supabase/migrations/20261021031741_configurable_email_receiving.sql", import.meta.url),
        "utf8",
      ),
    );
    await client.unsafe(
      readFileSync(
        new URL(
          "../../../../supabase/migrations/20261021040905_validate_configurable_email_receiving.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    receive = (await import("./receive-reply")).receiveApplicationReply;
    receiveConfigured = (await import("./receive-reply")).receiveConfiguredApplicationReply;
    forward = (await import("../email/receiving/forward")).forwardApplicationReply;
  });
  beforeEach(async () => {
    configured.provider = "ses";
    configured.failure = null;
    configured.send.mockReset().mockResolvedValue({ id: "provider-accepted" });
    await client.unsafe(
      "truncate migration_id_map, application_messages, webhook_logs, fixture_jobs, applications, profiles, organizations",
    );
    await client`update fixture_failure set enabled=false`;
    await client`insert into organizations(id,slug) values(${orgId}, 'camp')`;
    await client`insert into profiles(id,org_id,email) values(${interviewerId}, ${orgId}, 'interviewer@example.com')`;
    await client`insert into applications values(${appId}, ${orgId}, ${interviewerId})`;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: emailId, text: "Fixture body" }) }),
    );
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await client?.end();
  });
  const normalized = {
    provider: "ses" as const,
    messageId: "ses-message-1",
    from: event.data.from,
    recipients: event.data.to,
    subject: "Fixture",
    body: "Fixture body",
  };
  const context = {
    orgId,
    hostname: "camp.playaos.app",
    inboundDomain: "inbound.example.com",
    forwardingIntegrationId: appId,
  };
  it("retains received conversations even when the forwarding configuration is unavailable", async () => {
    configured.failure = new Error("Forwarding credentials unavailable");
    expect((await receiveConfigured(normalized, context)).status).toBe(200);
    expect(await client`select * from application_messages`).toHaveLength(1);
    const [row] = await client`select payload->'replyDelivery'->>'status' as status from webhook_logs`;
    expect(row.status).toBe("pending");
  });
  it("backs off transient preparation errors without permanently blocking or losing the reply", async () => {
    expect((await receiveConfigured(normalized, context)).status).toBe(200);
    configured.failure = new Error("Temporary database/Vault outage");
    const process = (await import("../email/receiving/forward")).processApplicationReplyForwards;
    expect(await process({ deadlineAt: Date.now() + 10_000 })).toMatchObject({ failed: 1, blocked: 0, moreDue: true });
    const [row] = await client`select payload->'replyDelivery' as delivery from webhook_logs`;
    expect(row.delivery.status).toBe("pending");
    expect(row.delivery.nextAttemptAt).toBeTruthy();
    expect(row.delivery.nextAttemptAt).toMatch(/^\d{4}-.*Z$/);
    expect(await process({ deadlineAt: Date.now() + 10_000 })).toMatchObject({ attempted: 0, moreDue: true });
    configured.failure = null;
    // Use a canonical ISO value for the next reservation's schema check.
    await client`update webhook_logs set payload=jsonb_set(payload,'{replyDelivery,nextAttemptAt}',to_jsonb(${new Date(Date.now() - 60_000).toISOString()}::text))`;
    expect(await process({ deadlineAt: Date.now() + 10_000 })).toMatchObject({ sent: 1, blocked: 0, moreDue: false });
  });
  it("commits one SES conversation/intent under concurrent deliveries and sends once under concurrent dispatch", async () => {
    const replies = await Promise.all(Array.from({ length: 6 }, () => receiveConfigured(normalized, context)));
    expect(replies.map((r) => r.status)).toEqual(new Array(6).fill(200));
    const receipts = await client`select id,payload from webhook_logs`;
    expect(receipts).toHaveLength(1);
    expect(await client`select * from application_messages`).toHaveLength(1);
    expect(await client`select * from fixture_jobs`).toHaveLength(0);
    await Promise.all(Array.from({ length: 6 }, () => forward(orgId, receipts[0].id)));
    expect(configured.send).toHaveBeenCalledTimes(1);
    const [row] = await client`select payload->'replyDelivery'->>'status' as status from webhook_logs`;
    expect(row.status).toBe("sent");
  });
  it("acknowledges duplicate receipts without reloading unavailable provider content", async () => {
    expect((await receiveConfigured(normalized, context)).status).toBe(200);
    const loadBody = vi.fn().mockRejectedValue(new Error("provider content removed"));
    const { body: _body, ...metadata } = normalized;
    expect((await receiveConfigured({ ...metadata, loadBody }, context)).status).toBe(200);
    expect(loadBody).not.toHaveBeenCalled();
  });
  it("does not forward to an interviewer demoted after receipt", async () => {
    expect((await receiveConfigured(normalized, context)).status).toBe(200);
    await client`update profiles set role='member'`;
    const process = (await import("../email/receiving/forward")).processApplicationReplyForwards;
    expect(await process({ deadlineAt: Date.now() + 10000 })).toMatchObject({ blocked: 1, sent: 0 });
    expect(configured.send).not.toHaveBeenCalled();
  });
  it("holds an uncertain SES forward durably instead of retrying after a lost response", async () => {
    expect((await receiveConfigured(normalized, context)).status).toBe(200);
    const [receipt] = await client`select id from webhook_logs`;
    configured.send.mockRejectedValue(new Error("lost response"));
    await forward(orgId, receipt.id);
    await forward(orgId, receipt.id);
    expect(configured.send).toHaveBeenCalledTimes(1);
    const [row] = await client`select payload->'replyDelivery'->>'status' as status from webhook_logs`;
    expect(row.status).toBe("uncertain");
  });
  it("uses a separately selected Resend sender for SES-received replies", async () => {
    configured.provider = "resend";
    expect((await receiveConfigured(normalized, context)).status).toBe(200);
    const [receipt] = await client`select id from webhook_logs`;
    await forward(orgId, receipt.id);
    expect(configured.send).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: `application-reply/${receipt.id}` }),
    );
  });
  it("blocks invalid configuration without starving newer work", async () => {
    expect((await receiveConfigured(normalized, context)).status).toBe(200);
    configured.failure = new (await import("../email/receiving/types")).EmailConfigurationError(
      "Invalid configured sender",
    );
    const process = (await import("../email/receiving/forward")).processApplicationReplyForwards;
    expect(await process({ deadlineAt: Date.now() + 10_000 })).toMatchObject({ failed: 1, blocked: 1, moreDue: false });
    expect(await process({ deadlineAt: Date.now() + 10_000 })).toMatchObject({ attempted: 0, blocked: 1 });
    expect(configured.send).not.toHaveBeenCalled();
  });
  it("serializes concurrent deliveries into one message and one queue entry", async () => {
    const replies = await Promise.all(Array.from({ length: 6 }, () => receive(event, "camp.playaos.app")));
    expect(replies.map((response) => response.status)).toEqual(new Array(6).fill(200));
    const [row] = await client`select (select count(*) from application_messages)::int as messages,
      (select count(*) from webhook_logs)::int as receipts, (select count(*) from fixture_jobs)::int as jobs`;
    expect(row).toEqual({ messages: 1, receipts: 1, jobs: 1 });
  });
  it("rolls back the conversation when enqueue fails and succeeds on provider retry", async () => {
    await client`update fixture_failure set enabled=true`;
    expect((await receive(event, "camp.playaos.app")).status).toBe(503);
    expect(await client`select * from application_messages`).toHaveLength(0);
    expect(await client`select * from webhook_logs`).toHaveLength(0);
    await client`update fixture_failure set enabled=false`;
    expect((await receive(event, "camp.playaos.app")).status).toBe(200);
    expect(await client`select * from application_messages`).toHaveLength(1);
    expect(await client`select * from fixture_jobs`).toHaveLength(1);
  });
  it("routes a pre-cutover invitation through the same camp migration map", async () => {
    await client`insert into migration_id_map values(${orgId}, 'applications', ${emailId}, ${appId})`;
    const oldInvitation = { ...event, data: { ...event.data, to: [`reply-${emailId}@inbound.example.com`] } };
    expect((await receive(oldInvitation, "camp.playaos.app")).status).toBe(200);
    const [message] = await client`select application_id from application_messages`;
    expect(message.application_id).toBe(appId);
  });
  it("does not accept an application from a different camp", async () => {
    await client`update applications set org_id='55555555-5555-4555-8555-555555555555'`;
    expect((await receive(event, "camp.playaos.app")).status).toBe(404);
    expect(await client`select * from application_messages`).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
  });
});
