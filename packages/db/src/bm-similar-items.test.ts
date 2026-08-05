import { describe, expect, it } from "vitest";

import { describeSimilarAvailability, similarReason } from "./queries/bm";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * PLA-1035. Replaces the withdrawn D4 graph (PLA-1017), which was impossible on
 * this data: bm_events.hosted_by_camp_uid is single-valued, so no event links
 * two camps and the camp->event->camp projection was provably empty.
 */

const MIGRATION_RELATIVE = "supabase/migrations/20260805190925_pla1035_bm_similar_items.sql";

function resolveMigrationPath(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, MIGRATION_RELATIVE);
    if (existsSync(candidate)) return candidate;
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${MIGRATION_RELATIVE} from ${process.cwd()}`);
}

const migrationSql = readFileSync(resolveMigrationPath(), "utf8");

describe("PLA-1035 bm_similar_items SQL", () => {
  it("never returns the seed as its own neighbour", () => {
    expect(migrationSql).toMatch(/be\.uid <> p_seed_uid/);
  });

  it("scopes to the same resource and year", () => {
    expect(migrationSql).toMatch(/be\.resource = p_resource/);
    expect(migrationSql).toMatch(/be\.year = p_year/);
  });

  it("reports similarity, not raw distance", () => {
    // A compact card's `score` implies bigger-is-better; `<=>` returns distance,
    // where bigger is worse. Returning it raw would invert every ranking a
    // consumer builds on top.
    expect(migrationSql).toMatch(/1 - \(be\.embedding <=> s\.embedding\)/);
  });

  it("orders by the same operator as the hybrid search semantic leg", () => {
    // So "similar" means one thing across both surfaces.
    expect(migrationSql).toMatch(/ORDER BY be\.embedding <=> s\.embedding, be\.uid/);
  });

  it("exposes the seed's embedding state separately", () => {
    // An unembedded seed and a genuinely isolated one both yield zero rows.
    // Conflating them is the silent ambiguity that let PLA-1034 run 54 times
    // unnoticed, so the state is an explicit check rather than an inference.
    expect(migrationSql).toMatch(/create or replace function public\.bm_has_embedding/i);
  });

  it("is locked down to service_role", () => {
    expect(migrationSql).toMatch(/revoke all on function public\.bm_similar_items.* from public/i);
    expect(migrationSql).toMatch(/grant execute on function public\.bm_similar_items.* to service_role/i);
  });
});

describe("similarReason", () => {
  it("names the shared thing when it is known", () => {
    expect(similarReason(true, "same camp", "Bat Haus")).toBe("same camp (Bat Haus)");
    expect(similarReason(true, "same type", "Music/Party")).toBe("same type (Music/Party)");
  });

  // hosted_by_camp_uid is a soft reference and event_type is jsonb, so a match
  // can be real while the joined name or label is null. Naming the shared thing
  // is the point of the reason, so "same camp (null)" is worse than dropping the
  // parenthetical entirely.
  it("degrades to the bare reason rather than naming null", () => {
    expect(similarReason(true, "same camp", null)).toBe("same camp");
    expect(similarReason(true, "same type", undefined)).toBe("same type");
    expect(similarReason(true, "same camp", "")).toBe("same camp");
  });

  it("emits nothing when the attribute does not match", () => {
    expect(similarReason(false, "same camp", "Bat Haus")).toBeNull();
  });
});

describe("describeSimilarAvailability", () => {
  it("stays silent when neighbours were returned", () => {
    expect(describeSimilarAvailability({ state: "ok" }, "camp", "u1", 2026)).toBeNull();
  });

  it("distinguishes an unindexed seed from a missing one", () => {
    const notFound = describeSimilarAvailability({ state: "seed_not_found" }, "camp", "u1", 2026);
    const notEmbedded = describeSimilarAvailability({ state: "seed_not_embedded" }, "camp", "u1", 2026);

    expect(notFound).toContain("u1");
    expect(notFound).toMatch(/check the uid/i);
    expect(notEmbedded).toMatch(/not been indexed/i);
    expect(notEmbedded).toMatch(/try again/i);
    // The whole point: a caller must be able to tell "wrong uid" from "wait".
    expect(notFound).not.toBe(notEmbedded);
  });

  it("explains an empty index rather than returning a bare empty list", () => {
    expect(describeSimilarAvailability({ state: "no_neighbours" }, "event", "e1", 2026)).toMatch(
      /nothing else in 2026 has been indexed/i,
    );
  });

  it("covers every state the union allows", () => {
    // Exhaustiveness: a new state added to BmSimilarAvailability without wording
    // here would return undefined and surface as a silently missing note.
    for (const state of ["seed_not_found", "seed_not_embedded", "no_neighbours"] as const) {
      expect(describeSimilarAvailability({ state }, "camp", "u1", 2026), state).toBeTruthy();
    }
  });
});
