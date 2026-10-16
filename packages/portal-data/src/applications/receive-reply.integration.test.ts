// @vitest-environment node
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
      create table organizations(id uuid primary key, slug text);
      create table profiles(id uuid primary key, org_id uuid, email text);
      create table applications(id uuid primary key, org_id uuid, assigned_interviewer_id uuid);
      create table application_messages(id uuid default gen_random_uuid(), application_id uuid,
        direction text, from_email text, to_email text, subject text, body text, resend_id text,
        sender_user_id uuid, sent_at timestamptz default now(), created_at timestamptz default now(), org_id uuid);
      create table webhook_logs(id uuid default gen_random_uuid(), provider text, event_type text,
        payload jsonb, processed_at timestamptz, processing_status text, error_message text,
        created_at timestamptz default now(), org_id uuid, provider_event_id text,
        unique(provider, provider_event_id));
      create table fixture_jobs(payload jsonb);
      create table fixture_failure(enabled boolean);
      insert into fixture_failure values(false);
      create function public.pgmq_send(text,jsonb) returns bigint language plpgsql as $$
      begin
        if (select enabled from fixture_failure) then raise exception 'fixture queue unavailable'; end if;
        insert into fixture_jobs values($2); return 1;
      end $$;
    `);
    receive = (await import("./receive-reply")).receiveApplicationReply;
  });
  beforeEach(async () => {
    await client.unsafe(
      "truncate migration_id_map, application_messages, webhook_logs, fixture_jobs, applications, profiles, organizations",
    );
    await client`update fixture_failure set enabled=false`;
    await client`insert into organizations values(${orgId}, 'camp')`;
    await client`insert into profiles values(${interviewerId}, ${orgId}, 'interviewer@example.com')`;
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
