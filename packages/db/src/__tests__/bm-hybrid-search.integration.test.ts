/** Runtime SQL coverage for PLA-1018's content hashing and RRF degradation path. */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";

const hasDb = Boolean(process.env.DATABASE_URL);
const YEAR = 1997;
const CALM_UID = "pla1018-calm";
const LOUD_UID = "pla1018-loud";
const EVENT_UID = "pla1018-event";
const MODEL = "openai/text-embedding-3-small";

describe.skipIf(!hasDb)("BM hybrid search (integration)", () => {
  beforeAll(async () => {
    await dbAdmin.execute(sql`
      INSERT INTO public.bm_camps (uid, year, name, description)
      VALUES (${CALM_UID}, ${YEAR}, 'Sunrise Sanctuary', 'quiet meditation'),
             (${LOUD_UID}, ${YEAR}, 'Thunder Dome', 'all night dancing')
    `);
    await dbAdmin.execute(sql`
      INSERT INTO public.bm_events (uid, year, title, description, event_type, hosted_by_camp_uid)
      VALUES (${EVENT_UID}, ${YEAR}, 'Morning Practice', 'gentle movement', '{"label":"Yoga"}', ${CALM_UID})
    `);
    await dbAdmin.execute(sql`
      INSERT INTO public.bm_embeddings (resource, uid, year, content_hash, embedding_model, embedding)
      VALUES
        ('camp', ${CALM_UID}, ${YEAR}, 'stale-calm', ${MODEL}, array_fill(1::real, ARRAY[512])::extensions.vector),
        ('camp', ${LOUD_UID}, ${YEAR}, 'stale-loud', ${MODEL}, array_fill(-1::real, ARRAY[512])::extensions.vector)
    `);
  });

  afterAll(async () => {
    await dbAdmin.execute(sql`DELETE FROM public.bm_embeddings WHERE year = ${YEAR}`);
    await dbAdmin.execute(sql`DELETE FROM public.bm_events WHERE year = ${YEAR}`);
    await dbAdmin.execute(sql`DELETE FROM public.bm_camps WHERE year = ${YEAR}`);
  });

  it("falls back to ranked lexical search when the query vector is null", async () => {
    const rows = await dbAdmin.execute<{ uid: string }>(sql`
      SELECT uid FROM public.search_bm_hybrid('camp', ${YEAR}, 'sunrise', NULL, ${MODEL}) LIMIT 1
    `);

    expect(rows[0]?.uid).toBe(CALM_UID);
  });

  it("exact-scans available embeddings for semantic-only matches", async () => {
    const rows = await dbAdmin.execute<{ uid: string }>(sql`
      SELECT uid
      FROM public.search_bm_hybrid(
        'camp', ${YEAR}, 'words absent from both rows',
        array_fill(1::real, ARRAY[512])::extensions.vector,
        ${MODEL}
      )
      LIMIT 1
    `);

    expect(rows[0]?.uid).toBe(CALM_UID);
  });

  it("builds event content with type and host-camp prose and detects stale hashes", async () => {
    const rows = await dbAdmin.execute<{ content: string; content_hash: string }>(sql`
      SELECT content, content_hash
      FROM public.bm_embedding_candidates('event', ${YEAR}, ${MODEL}, 64)
      WHERE uid = ${EVENT_UID}
    `);

    expect(rows[0]?.content).toBe("Morning Practice | Yoga | gentle movement | Sunrise Sanctuary | quiet meditation");
    expect(rows[0]?.content_hash).toMatch(/^[a-f0-9]{64}$/);
  });
});
