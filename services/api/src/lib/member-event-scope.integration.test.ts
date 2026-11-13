// @vitest-environment node

/**
 * playa-0i3qp.11.126: member self-reads leave draft events out (ADR-128), against an isolated local
 * Postgres. The unit tests mock `resolveEventScope`; this runs `resolveMemberYearedEventScope` over
 * real `events` rows, so a status filter that drifts from the stored values fails here.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { EventRequiredError, NotFoundError, ValidationError } from "./errors";
import { resolveMemberYearedEventScope } from "./event-scope";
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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

/** One published event plus a draft. */
const BESIDE = 2047;
/** A draft only. */
const DRAFTS_ONLY = 2048;
/** Two published events plus a draft. */
const SEVERAL = 2049;
const ids = {
  org: randomUUID(),
  published: randomUUID(),
  draft: randomUUID(),
  lonelyDraft: randomUUID(),
  first: randomUUID(),
  second: randomUUID(),
  thirdDraft: randomUUID(),
};

describe.skipIf(!client)("resolveMemberYearedEventScope over real events (integration)", () => {
  const sql = client as postgres.Sql;

  beforeAll(async () => {
    await sql`INSERT INTO organizations (id, name, slug) VALUES (${ids.org}, 'Member drafts', ${`member-drafts-${ids.org}`})`;
    const rows: [string, string, number, string][] = [
      [ids.published, "published", BESIDE, "Burn"],
      [ids.draft, "draft", BESIDE, "Secret"],
      [ids.lonelyDraft, "draft", DRAFTS_ONLY, "Lonely"],
      [ids.first, "published", SEVERAL, "First"],
      [ids.second, "published", SEVERAL, "Second"],
      [ids.thirdDraft, "draft", SEVERAL, "Hidden"],
    ];
    for (const [id, status, year, name] of rows) {
      await sql`
        INSERT INTO events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES (${id}, ${ids.org}, ${`e-${id}`}, ${name}, ${status}, ${`${year}-08-30`}, ${`${year}-09-07`}, 'America/Los_Angeles')
      `;
    }
  });

  afterAll(async () => {
    await sql`DELETE FROM events WHERE org_id = ${ids.org}`;
    await sql`DELETE FROM organizations WHERE id = ${ids.org}`;
    await sql.end();
  });

  it("resolves the year's one published event when a draft sits beside it", async () => {
    await expect(resolveMemberYearedEventScope(ids.org, { year: BESIDE }, false)).resolves.toMatchObject({
      kind: "event",
      event: { id: ids.published },
      year: BESIDE,
    });
  });

  it("reads a year of drafts only as the annual year", async () => {
    await expect(resolveMemberYearedEventScope(ids.org, { year: DRAFTS_ONLY }, false)).resolves.toEqual({
      kind: "annual",
      year: DRAFTS_ONLY,
    });
  });

  it("is 409 listing only the published events when several remain", async () => {
    const error = await resolveMemberYearedEventScope(ids.org, { year: SEVERAL }, false).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(EventRequiredError);
    const candidates = (error as EventRequiredError).extra?.candidates as { id: string }[];
    expect(candidates.map((candidate) => candidate.id).sort()).toEqual([ids.first, ids.second].sort());
  });

  it("is 404 for a draft eventId, and for any eventId with a year that disagrees", async () => {
    await expect(resolveMemberYearedEventScope(ids.org, { eventId: ids.draft }, false)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      resolveMemberYearedEventScope(ids.org, { eventId: ids.published, year: SEVERAL }, false),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("leaves an active admin on the unfiltered resolution", async () => {
    await expect(resolveMemberYearedEventScope(ids.org, { eventId: ids.draft }, true)).resolves.toMatchObject({
      kind: "event",
      event: { id: ids.draft },
    });
    await expect(resolveMemberYearedEventScope(ids.org, { year: BESIDE }, true)).rejects.toBeInstanceOf(
      EventRequiredError,
    );
    await expect(
      resolveMemberYearedEventScope(ids.org, { eventId: ids.published, year: SEVERAL }, true),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
