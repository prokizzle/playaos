// @vitest-environment node

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { randomUUID } from "node:crypto";

const runtimeRequested = process.env.REQUIRE_RLS_TESTS === "1";
const databaseUrl = runtimeRequested ? process.env.DATABASE_URL : undefined;
if (runtimeRequested && !databaseUrl) throw new Error("DATABASE_URL required for runtime tests");
if (databaseUrl && !["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("Apple session runtime tests require a local database");
}

describe.skipIf(!databaseUrl)("Apple session revocation (real PostgreSQL)", () => {
  const db = postgres(databaseUrl ?? "postgres://localhost/unused", { max: 1 });
  async function rollbackTest(run: (tx: postgres.TransactionSql) => Promise<void>) {
    const rollback = Symbol("rollback");
    try {
      await db.begin(async (tx) => {
        await run(tx);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  }
  beforeAll(async () => {
    await db`SELECT 'public.revoke_apple_user_sessions(uuid)'::regprocedure`;
  });
  afterAll(async () => {
    await db.end();
  });

  it("removes only the banned user's sessions and cascades refresh tokens, including on retry", async () => {
    await rollbackTest(async (tx) => {
      const user = randomUUID();
      const other = randomUUID();
      const sessions = [randomUUID(), randomUUID(), randomUUID()];
      await tx`INSERT INTO auth.users (id, banned_until) VALUES (${user}, now() + interval '1 day'), (${other}, NULL)`;
      await tx`INSERT INTO auth.sessions (id, user_id) VALUES (${sessions[0]}, ${user}), (${sessions[1]}, ${user}), (${sessions[2]}, ${other})`;
      for (const [i, session] of sessions.entries()) {
        await tx`INSERT INTO auth.refresh_tokens (token, user_id, session_id) VALUES (${randomUUID()}, ${i === 2 ? other : user}, ${session})`;
      }
      await tx`SET LOCAL ROLE service_role`;
      await tx`SELECT public.revoke_apple_user_sessions(${user}::uuid)`;
      await tx`SELECT public.revoke_apple_user_sessions(${user}::uuid)`;
      await tx`RESET ROLE`;
      expect(await tx`SELECT id FROM auth.sessions WHERE user_id = ${user}`).toHaveLength(0);
      expect(await tx`SELECT id FROM auth.refresh_tokens WHERE user_id = ${user}`).toHaveLength(0);
      expect(await tx`SELECT id FROM auth.sessions WHERE user_id = ${other}`).toHaveLength(1);
      expect(await tx`SELECT id FROM auth.refresh_tokens WHERE user_id = ${other}`).toHaveLength(1);
    });
  });

  it("rejects unbanned, unknown and null users without deleting sessions", async () => {
    await rollbackTest(async (tx) => {
      const user = randomUUID();
      await tx`INSERT INTO auth.users (id) VALUES (${user})`;
      await tx`INSERT INTO auth.sessions (id, user_id) VALUES (${randomUUID()}, ${user})`;
      for (const id of [user, randomUUID(), null]) {
        await expect(
          tx.savepoint(async (sp) => {
            await sp`SET LOCAL ROLE service_role`;
            await sp`SELECT public.revoke_apple_user_sessions(${id}::uuid)`;
          }),
        ).rejects.toThrow(/banned/i);
      }
      expect(await tx`SELECT id FROM auth.sessions WHERE user_id = ${user}`).toHaveLength(1);
    });
  });

  it.each(["anon", "authenticated"])("rejects execution as %s", async (role) => {
    await rollbackTest(async (tx) => {
      await expect(
        tx.savepoint(async (sp) => {
          await sp.unsafe(`SET LOCAL ROLE ${role}`);
          await sp`SELECT public.revoke_apple_user_sessions(${randomUUID()}::uuid)`;
        }),
      ).rejects.toThrow(/permission denied/i);
    });
  });
});
