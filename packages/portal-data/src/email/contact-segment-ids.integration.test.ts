// @vitest-environment node

/**
 * playa-0i3qp.11.4.13: contact setup merges each scope's Resend segment ids into
 * org_integrations.metadata, against an isolated local Postgres. A merge never replaces the
 * metadata: concurrent setups for two events, and a setup racing another metadata key, keep every
 * key the others wrote.
 */

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { storeContactSegmentIds, storeEventPropertySuffix } from "./contact-sync-admin";
import { randomUUID } from "node:crypto";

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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const ids = { org: randomUUID(), integration: randomUUID() };
const EVENTS = Array.from({ length: 6 }, () => randomUUID());

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function metadata() {
  const [row] = await sql()<{ metadata: Record<string, unknown> }[]>`
    SELECT metadata FROM public.org_integrations WHERE id = ${ids.integration}`;
  return row?.metadata ?? {};
}

describe.skipIf(!client)("contact segment ids merge into integration metadata (playa-0i3qp.11.4.13)", () => {
  beforeAll(async () => {
    await sql()`INSERT INTO public.organizations (id, name, slug)
      VALUES (${ids.org}, 'Segment merge', ${`segment-merge-${ids.org}`})`;
    await sql()`INSERT INTO public.org_integrations (id, org_id, provider, category, metadata, is_active)
      VALUES (${ids.integration}, ${ids.org}, 'resend', 'marketing', '{}'::jsonb, true)`;
  });

  beforeEach(async () => {
    await sql()`UPDATE public.org_integrations
      SET metadata = ${sql().json({
        fromAddress: "Camp <camp@example.com>",
        segmentIds: { allMembers: "seg-all", unpaidDues: "seg-annual-unpaid" },
        segmentIdsByScope: { "year:2041": { unpaidDues: "seg-annual-unpaid" } },
      })}
      WHERE id = ${ids.integration}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client`DELETE FROM public.org_integrations WHERE id = ${ids.integration}`;
    await client`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    await client.end();
  });

  it("adds an event's scoped ids beside the existing keys", async () => {
    await storeContactSegmentIds(ids.org, ids.integration, {
      campWide: {},
      scopeKey: `event:${EVENTS[0]}`,
      scoped: { unpaidDues: "seg-e0-unpaid" },
    });

    expect(await metadata()).toEqual({
      fromAddress: "Camp <camp@example.com>",
      segmentIds: { allMembers: "seg-all", unpaidDues: "seg-annual-unpaid" },
      segmentIdsByScope: {
        "year:2041": { unpaidDues: "seg-annual-unpaid" },
        [`event:${EVENTS[0]}`]: { unpaidDues: "seg-e0-unpaid" },
      },
    });
  });

  it("creates segmentIdsByScope on metadata that has none yet", async () => {
    await sql()`UPDATE public.org_integrations
      SET metadata = ${sql().json({ fromAddress: "Camp <camp@example.com>" })}
      WHERE id = ${ids.integration}`;

    await storeContactSegmentIds(ids.org, ids.integration, {
      campWide: { allMembers: "seg-all" },
      scopeKey: "year:2041",
      scoped: { unpaidDues: "seg-annual-unpaid" },
    });

    expect(await metadata()).toEqual({
      fromAddress: "Camp <camp@example.com>",
      segmentIds: { allMembers: "seg-all" },
      segmentIdsByScope: { "year:2041": { unpaidDues: "seg-annual-unpaid" } },
    });
  });

  it("keeps every event's ids when several setups run at once", async () => {
    await Promise.all(
      EVENTS.map((eventId, index) =>
        storeContactSegmentIds(ids.org, ids.integration, {
          campWide: index === 0 ? { admins: "seg-admins" } : {},
          scopeKey: `event:${eventId}`,
          scoped: { needsTicket: `seg-${index}-ticket` },
        }),
      ),
    );

    const stored = (await metadata()) as {
      segmentIds: Record<string, string>;
      segmentIdsByScope: Record<string, Record<string, string>>;
    };
    expect(stored.segmentIds).toEqual({ allMembers: "seg-all", unpaidDues: "seg-annual-unpaid", admins: "seg-admins" });
    expect(stored.segmentIdsByScope["year:2041"]).toEqual({ unpaidDues: "seg-annual-unpaid" });
    for (const [index, eventId] of EVENTS.entries())
      expect(stored.segmentIdsByScope[`event:${eventId}`]).toEqual({ needsTicket: `seg-${index}-ticket` });
  });

  it("keeps the first stored camp-wide id when two event setups create the same one (#2374 review)", async () => {
    await sql()`UPDATE public.org_integrations
      SET metadata = ${sql().json({ segmentIds: { allMembers: "seg-all" } })}
      WHERE id = ${ids.integration}`;

    const results = await Promise.all(
      [EVENTS[2], EVENTS[3]].map((eventId, index) =>
        storeContactSegmentIds(ids.org, ids.integration, {
          campWide: { admins: `seg-admins-${index}` },
          scopeKey: `event:${eventId}`,
          scoped: { needsTicket: `seg-${index}-ticket` },
          preserveCampWide: true,
        }),
      ),
    );

    const stored = (await metadata()) as { segmentIds: Record<string, string> };
    expect(["seg-admins-0", "seg-admins-1"]).toContain(stored.segmentIds.admins);
    expect(stored.segmentIds.allMembers).toBe("seg-all");
    // Both setups return the id that won, never their own losing one.
    for (const result of results) expect(result.campWide.admins).toBe(stored.segmentIds.admins);
  });

  it("replaces a stored empty camp-wide id with an event setup's new one (#2374 review)", async () => {
    // A failed annual setup left allMembers empty; the event setup created its replacement.
    await sql()`UPDATE public.org_integrations
      SET metadata = ${sql().json({ segmentIds: { allMembers: "", admins: "seg-admins" } })}
      WHERE id = ${ids.integration}`;

    const result = await storeContactSegmentIds(ids.org, ids.integration, {
      campWide: { allMembers: "seg-all-new" },
      scopeKey: `event:${EVENTS[5]}`,
      scoped: { needsTicket: "seg-5-ticket" },
      preserveCampWide: true,
    });

    const stored = (await metadata()) as { segmentIds: Record<string, string> };
    expect(stored.segmentIds).toEqual({ allMembers: "seg-all-new", admins: "seg-admins" });
    expect(result.campWide).toEqual({ allMembers: "seg-all-new", admins: "seg-admins" });
  });

  it("keeps a working camp-wide id when an annual setup fails to recreate it (#2374 review)", async () => {
    await sql()`UPDATE public.org_integrations
      SET metadata = ${sql().json({
        segmentIds: { allMembers: "seg-good" },
        segmentIdsByScope: { "year:2041": { unpaidDues: "seg-unpaid-good" } },
      })}
      WHERE id = ${ids.integration}`;

    const result = await storeContactSegmentIds(ids.org, ids.integration, {
      campWide: { allMembers: "", admins: "seg-admins", unpaidDues: "" },
      scopeKey: "year:2041",
      scoped: { unpaidDues: "", needsTicket: "seg-ticket" },
    });

    const stored = (await metadata()) as {
      segmentIds: Record<string, string>;
      segmentIdsByScope: Record<string, Record<string, string>>;
    };
    expect(stored.segmentIds).toEqual({ allMembers: "seg-good", admins: "seg-admins" });
    expect(stored.segmentIdsByScope["year:2041"]).toEqual({ unpaidDues: "seg-unpaid-good", needsTicket: "seg-ticket" });
    expect(result).toEqual({
      campWide: { allMembers: "seg-good", admins: "seg-admins" },
      scoped: { unpaidDues: "seg-unpaid-good", needsTicket: "seg-ticket" },
    });
  });

  it("keeps an event's stored property suffix and stores one only when absent (#2374 review)", async () => {
    const key = `event:${EVENTS[4]}`;
    await storeContactSegmentIds(ids.org, ids.integration, {
      campWide: {},
      scopeKey: key,
      scoped: { needsTicket: "t" },
    });

    await expect(storeEventPropertySuffix(ids.org, ids.integration, key, "burn_aaaaaaaa")).resolves.toBe(
      "burn_aaaaaaaa",
    );
    await expect(storeEventPropertySuffix(ids.org, ids.integration, key, "renamed_aaaaaaaa")).resolves.toBe(
      "burn_aaaaaaaa",
    );
    const stored = (await metadata()) as { segmentIdsByScope: Record<string, Record<string, string>> };
    expect(stored.segmentIdsByScope[key]).toEqual({ needsTicket: "t", propertySuffix: "burn_aaaaaaaa" });
  });

  it("keeps a metadata key another writer set while the setup ran", async () => {
    await Promise.all([
      storeContactSegmentIds(ids.org, ids.integration, {
        campWide: {},
        scopeKey: `event:${EVENTS[1]}`,
        scoped: { needsTicket: "seg-e1-ticket" },
      }),
      sql()`UPDATE public.org_integrations
        SET metadata = metadata || '{"replyTo": "hello@example.com"}'::jsonb
        WHERE id = ${ids.integration}`,
    ]);

    expect(await metadata()).toMatchObject({
      replyTo: "hello@example.com",
      fromAddress: "Camp <camp@example.com>",
      segmentIdsByScope: { [`event:${EVENTS[1]}`]: { needsTicket: "seg-e1-ticket" } },
    });
  });
});
