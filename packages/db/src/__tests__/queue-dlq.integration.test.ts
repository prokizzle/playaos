import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { randomUUID } from "node:crypto";

const localDb = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL ?? "").hostname);
  } catch {
    return false;
  }
})();

describe.skipIf(!localDb)("atomic queue DLQ handoff (local integration)", () => {
  it.each([false, true])("moves an exhausted message once (active lease: %s)", async (active) => {
    await expect(
      dbAdmin.transaction(async (tx) => {
        const marker = randomUUID();
        const org = [{ id: randomUUID() }];
        await tx.execute(
          sql`INSERT INTO public.organizations (id, name, slug) VALUES (${org[0].id}, 'DLQ fixture', ${randomUUID()})`,
        );
        const log = randomUUID();
        await tx.execute(sql`INSERT INTO public.webhook_logs (id, org_id, provider, event_type, payload)
        VALUES (${log}, ${org[0].id}, 'givebutter', 'test', ${JSON.stringify({ playaos_replay_state: "queued", playaos_replay_version: 1, playaos_replay_dispatch_until: new Date(Date.now() + (active ? 60000 : -60000)).toISOString() })}::jsonb)`);
        const sent = await tx.execute<{ id: string }>(sql`SELECT pgmq.send('playaos_givebutter_replay_queue',
        ${JSON.stringify({ orgId: org[0].id, webhookLogId: log, replayVersion: 1, marker })}::jsonb) AS id`);
        const id = sent[0].id;
        for (let attempt = 0; attempt < 2; attempt++) {
          if (active) {
            await expect(
              tx.transaction(async (nested) => {
                await nested.execute(
                  sql`SELECT public.pgmq_move_to_dlq('playaos_givebutter_replay_queue', ${id}::bigint, 'exhausted', 5)`,
                );
              }),
            ).rejects.toMatchObject({ cause: { message: expect.stringContaining("dispatch is in progress") } });
          } else {
            const result = await tx.execute<{ moved: boolean }>(
              sql`SELECT public.pgmq_move_to_dlq('playaos_givebutter_replay_queue', ${id}::bigint, 'exhausted', 5) AS moved`,
            );
            expect(result[0].moved).toBe(attempt === 0);
          }
        }
        const copies = await tx.execute(
          sql`SELECT msg_id FROM pgmq.q_playaos_givebutter_replay_dlq WHERE message->>'marker' = ${marker}`,
        );
        const source = await tx.execute(
          sql`SELECT msg_id FROM pgmq.q_playaos_givebutter_replay_queue WHERE msg_id = ${id}::bigint`,
        );
        const state = await tx.execute<{ state: string }>(
          sql`SELECT payload->>'playaos_replay_state' AS state FROM public.webhook_logs WHERE id = ${log}`,
        );
        expect(copies).toHaveLength(active ? 0 : 1);
        expect(source).toHaveLength(active ? 1 : 0);
        expect(state[0].state).toBe(active ? "queued" : "failed");
        throw new Error("__queue_dlq_rollback__");
      }),
    ).rejects.toThrow("__queue_dlq_rollback__");
  });
  it("rolls back a failed DLQ insert without losing the source", async () => {
    await expect(
      dbAdmin.transaction(async (tx) => {
        const marker = randomUUID();
        const sent = await tx.execute<{ id: string }>(
          sql`SELECT pgmq.send('playaos_email_queue', ${JSON.stringify({ marker })}::jsonb) AS id`,
        );
        await tx.execute(
          sql.raw(
            `CREATE FUNCTION pg_temp.reject_dlq_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced DLQ failure'; END $$`,
          ),
        );
        await tx.execute(
          sql.raw(
            `CREATE TRIGGER reject_dlq_fixture BEFORE INSERT ON pgmq.q_playaos_email_dlq FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_dlq_fixture()`,
          ),
        );
        await expect(
          tx.transaction(async (nested) => {
            await nested.execute(
              sql`SELECT public.pgmq_move_to_dlq('playaos_email_queue', ${sent[0].id}::bigint, 'exhausted', 3)`,
            );
          }),
        ).rejects.toMatchObject({ cause: { message: "forced DLQ failure" } });
        const source = await tx.execute(
          sql`SELECT msg_id FROM pgmq.q_playaos_email_queue WHERE msg_id = ${sent[0].id}::bigint`,
        );
        const copies = await tx.execute(
          sql`SELECT msg_id FROM pgmq.q_playaos_email_dlq WHERE message->>'marker' = ${marker}`,
        );
        expect(source).toHaveLength(1);
        expect(copies).toHaveLength(0);
        throw new Error("__queue_dlq_rollback__");
      }),
    ).rejects.toThrow("__queue_dlq_rollback__");
  });
  it("serializes simultaneous retries into one DLQ copy", async () => {
    const marker = randomUUID();
    const sent = await dbAdmin.execute<{ id: string }>(
      sql`SELECT pgmq.send('playaos_email_queue', ${JSON.stringify({ marker })}::jsonb) AS id`,
    );
    try {
      const results = await Promise.all(
        [0, 1].map(() =>
          dbAdmin.execute<{ moved: boolean }>(
            sql`SELECT public.pgmq_move_to_dlq('playaos_email_queue', ${sent[0].id}::bigint, 'exhausted', 3) AS moved`,
          ),
        ),
      );
      expect(results.map((rows) => rows[0].moved).sort()).toEqual([false, true]);
      const copies = await dbAdmin.execute(
        sql`SELECT msg_id FROM pgmq.q_playaos_email_dlq WHERE message->>'marker' = ${marker}`,
      );
      expect(copies).toHaveLength(1);
    } finally {
      await dbAdmin.execute(sql`DELETE FROM pgmq.q_playaos_email_queue WHERE message->>'marker' = ${marker}`);
      await dbAdmin.execute(sql`DELETE FROM pgmq.q_playaos_email_dlq WHERE message->>'marker' = ${marker}`);
    }
  });
  it.each(["anon", "authenticated"])("denies %s access", async (role) => {
    await expect(
      dbAdmin.transaction(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
        await tx.execute(sql`SELECT public.pgmq_move_to_dlq('playaos_email_queue', 0, 'test', 1)`);
      }),
    ).rejects.toMatchObject({ cause: { code: "42501" } });
  });
});
