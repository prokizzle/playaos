import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";

// Browser-required RLS predicates: callers cannot request another user's identity or mutate data.
const BROWSER_PREDICATES = [
  "current_is_org_admin(uuid)",
  "current_profile_ids_in_org(uuid)",
  "current_profile_can_read_event_requirements(uuid,uuid)",
  "summer_camp_event_in_org(uuid,uuid)",
  "summer_camp_event_open_in_org(uuid,uuid)",
];

const catalogQuery = sql`
  SELECT p.oid::regprocedure::text AS signature,
    has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
    has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d JOIN pg_extension e ON e.oid = d.refobjid
      WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
        -- Extension-owned event triggers cannot be invoked as ordinary RPC functions.
        AND e.extname = 'pgaudit' AND p.prorettype = 'event_trigger'::regtype
    )
`;

describe.skipIf(!process.env.DATABASE_URL)("SECURITY DEFINER browser grants (integration)", () => {
  it("only reviewed RLS predicates are executable by browser roles", async () => {
    const rows = await dbAdmin.execute(catalogQuery);
    expect(rows.length).toBeGreaterThan(BROWSER_PREDICATES.length);
    for (const row of rows) {
      if (BROWSER_PREDICATES.includes(String(row.signature))) continue;
      expect(row.anon_execute, `${row.signature}: anon`).toBe(false);
      expect(row.authenticated_execute, `${row.signature}: authenticated`).toBe(false);
      expect(row.service_execute, `${row.signature}: service_role`).toBe(true);
    }
    for (const signature of BROWSER_PREDICATES) {
      const row = rows.find((entry) => entry.signature === signature);
      expect(row, `${signature} must still exist`).toBeDefined();
      // Policies calling these apply TO authenticated; anon has no use for them (playa-0i3qp.20).
      expect(row?.anon_execute, `${signature}: anon`).toBe(false);
      expect(row?.authenticated_execute, signature).toBe(true);
    }
  });

  it.each(["anon", "authenticated"])("denies %s identity transfer before execution", async (role) => {
    let denial: unknown;
    try {
      await dbAdmin.transaction(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
        await tx.execute(sql`SELECT public.transfer_auth_identities(NULL::uuid, NULL::uuid)`);
        throw new Error("identity transfer was executable");
      });
    } catch (error) {
      denial = error;
    }
    const messages: string[] = [];
    for (let error = denial; error instanceof Error; error = (error as { cause?: unknown }).cause) {
      messages.push(error.message);
    }
    expect(messages.join(" | ")).toContain("permission denied for function transfer_auth_identities");
  });
});
