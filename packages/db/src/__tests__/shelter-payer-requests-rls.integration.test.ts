import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";

function errorChain(error: unknown): string {
  const messages: string[] = [];
  for (let current = error; current instanceof Error; current = current.cause) messages.push(current.message);
  return messages.join(" | ");
}

describe.skipIf(!process.env.DATABASE_URL_RLS)("shelter payer requests remain server-only", () => {
  it("enables RLS without browser policies", async () => {
    const rows = await dbAdmin.execute<{ enabled: boolean; policies: number }>(sql`
      SELECT c.relrowsecurity AS enabled,
        (SELECT count(*)::int FROM pg_policies WHERE schemaname = 'public' AND tablename = 'shelter_payer_requests') AS policies
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relname = 'shelter_payer_requests' AND n.nspname = 'public'
    `);
    expect(rows[0]).toMatchObject({ enabled: true, policies: 0 });
  });
  it.each(["anon", "authenticated"])("denies %s reads and writes even without data", async (role) => {
    for (const statement of [
      "SELECT * FROM public.shelter_payer_requests",
      "DELETE FROM public.shelter_payer_requests",
      "UPDATE public.shelter_payer_requests SET year = year",
      "INSERT INTO public.shelter_payer_requests DEFAULT VALUES",
    ]) {
      let error: unknown;
      try {
        await dbAdmin.transaction(async (tx) => {
          await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
          await tx.execute(sql.raw(statement));
          throw new Error("unexpected success");
        });
      } catch (caught) {
        error = caught;
      }
      expect(errorChain(error)).toContain("permission denied");
    }
  });
});
