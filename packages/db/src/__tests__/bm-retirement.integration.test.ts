import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";

const BM_JOBS = [
  "enqueue-bm-sync",
  "process-bm_sync",
  "process-bm_embed",
  "cron-bm-sync-alerts",
  "cron-bm-embedding-alerts",
];
describe.skipIf(!process.env.DATABASE_URL)("Burning Man background retirement", () => {
  it("removes BM schedules while retaining operational queues and historical data", async () => {
    const jobs = await dbAdmin.execute<{ jobname: string }>(sql`SELECT jobname FROM cron.job`);
    for (const name of BM_JOBS)
      expect(
        jobs.some((job) => job.jobname === name),
        name,
      ).toBe(false);
    const tables = await dbAdmin.execute<{ name: string | null }>(sql`
      SELECT to_regclass(name)::text AS name FROM unnest(ARRAY[
        'public.bm_events', 'public.bm_art', 'public.bm_camps', 'public.bm_occurrences',
        'public.bm_embeddings', 'public.bm_sync_runs',
        'pgmq.q_playaos_bm_sync_queue', 'pgmq.q_playaos_bm_embed_queue',
        'pgmq.q_playaos_email_queue'
      ]) name
    `);
    expect(tables).toHaveLength(9);
    expect(tables.every((row) => row.name !== null)).toBe(true);
  });
  it.each([
    ["sync", "SELECT public.enqueue_bm_sync_jobs(2026)"],
    ["embeddings", "SELECT public.enqueue_bm_embedding_job('camp', 2026)"],
  ])("refuses legacy/manual %s producers", async (_name, query) => {
    let failure: unknown;
    try {
      await dbAdmin.transaction(async (tx) => tx.execute(sql.raw(query)));
    } catch (error) {
      failure = error;
    }
    const messages: string[] = [];
    for (let error = failure; error instanceof Error; error = error.cause) messages.push(error.message);
    expect(messages.join(" | ")).toMatch(/retired/);
  });
});
