/**
 * Real Postgres path for PLA-346 hashids — requires DATABASE_URL and pg_hashids.
 * Proves salt is not session-GUC-dependent across auto-commit executes.
 * Gated on DATABASE_URL only (same as other packages/db integration suites).
 */
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)("hashids integration (PLA-346)", () => {
  // Lazy import so unit tests without DATABASE_URL don't load postgres.
  let encodePublicId: typeof import("./hashids").encodePublicId;
  let decodePublicId: typeof import("./hashids").decodePublicId;
  let dbAdmin: typeof import("./client").dbAdmin;

  beforeAll(async () => {
    process.env.PG_HASHIDS_SALT = process.env.PG_HASHIDS_SALT || "integration-test-salt-xx";
    ({ encodePublicId, decodePublicId } = await import("./hashids"));
    ({ dbAdmin } = await import("./client"));
    await dbAdmin.execute(sql`CREATE EXTENSION IF NOT EXISTS pg_hashids`);
  });

  afterAll(async () => {
    // nothing to tear down
  });

  it("round-trips 42 through id_encode/id_decode with salt bind params", async () => {
    const hash = await encodePublicId(42);
    expect(hash.length).toBeGreaterThanOrEqual(6);
    expect(hash).toMatch(/^[A-Za-z0-9]+$/);
    const back = await decodePublicId(hash);
    expect(back).toBe(42n);
  });

  it("second encode after first still works (no reliance on prior set_config)", async () => {
    const a = await encodePublicId(1);
    const b = await encodePublicId(2);
    expect(a).not.toBe(b);
    expect(await decodePublicId(a)).toBe(1n);
    expect(await decodePublicId(b)).toBe(2n);
  });
});
