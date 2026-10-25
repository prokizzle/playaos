import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { applications, organizations, profiles } from "../schema/schema";
import { randomUUID } from "node:crypto";

const required = process.env.REQUIRE_RLS_TESTS === "1";
if (
  required &&
  (!process.env.DATABASE_URL ||
    !["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(process.env.DATABASE_URL).hostname))
)
  throw new Error("Application receipt integration requires an explicitly provisioned local DATABASE_URL");
function messages(error: unknown): string {
  return error instanceof Error ? `${error.message} ${messages(error.cause)}` : String(error);
}

describe.skipIf(!required)("server-only public application receipt database invariants", () => {
  it("enforces org-scoped keys and immutable application receipts, allows legacy applications, and rolls failed receipts back atomically", async () => {
    const rollback = new Error("receipt-fixture-rollback");
    await expect(
      dbAdmin.transaction(async (tx) => {
        const orgA = randomUUID();
        const orgB = randomUUID();
        const key = randomUUID();
        await tx
          .insert(organizations)
          .values([orgA, orgB].map((id) => ({ id, name: "Receipt test", slug: `receipt-${id}` })));
        const people = Array.from({ length: 5 }, () => randomUUID());
        await tx.insert(profiles).values(
          people.map((id, index) => ({
            id,
            orgId: index === 1 ? orgB : orgA,
            referralCode: id.replaceAll("-", "").slice(0, 12),
            email: `${id}@receipt.test`,
            firstName: "Before",
          })),
        );
        const appIds = Array.from({ length: 5 }, () => randomUUID());
        await tx
          .insert(applications)
          .values(
            people
              .slice(0, 4)
              .map((userId, index) => ({ id: appIds[index], userId, orgId: index === 1 ? orgB : orgA, year: 2027 })),
          );
        for (const [orgId, applicationId] of [
          [orgA, appIds[0]],
          [orgB, appIds[1]],
        ])
          await tx.execute(
            sql`INSERT INTO public.public_application_submission_receipts (org_id,submission_key,application_id,accepted_year,payload_hash) VALUES (${orgId},${key},${applicationId},2027,'hash')`,
          );
        const legacy = await tx.execute<{ count: string }>(
          sql`SELECT count(*)::text AS count FROM public.applications a LEFT JOIN public.public_application_submission_receipts r ON r.application_id=a.id WHERE a.org_id=${orgA} AND r.application_id IS NULL`,
        );
        expect(Number(legacy[0].count)).toBe(2);
        let conflict: unknown;
        try {
          await tx.transaction(async (attempt) => {
            await attempt.update(profiles).set({ firstName: "Must roll back" }).where(eq(profiles.id, people[4]));
            await attempt.insert(applications).values({ id: appIds[4], userId: people[4], orgId: orgA, year: 2027 });
            await attempt.execute(
              sql`INSERT INTO public.public_application_submission_receipts (org_id,submission_key,application_id,accepted_year,payload_hash) VALUES (${orgA},${key},${appIds[4]},2027,'different')`,
            );
          });
        } catch (error) {
          conflict = error;
        }
        expect(messages(conflict)).toContain("public_application_submission_receipts_pkey");
        const profile = await tx
          .select({ firstName: profiles.firstName })
          .from(profiles)
          .where(eq(profiles.id, people[4]));
        expect(profile[0].firstName).toBe("Before");
        expect(
          await tx.select({ id: applications.id }).from(applications).where(eq(applications.id, appIds[4])),
        ).toHaveLength(0);
        let replacement: unknown;
        try {
          await tx.transaction(async (attempt) => {
            await attempt.execute(
              sql`INSERT INTO public.public_application_submission_receipts (org_id,submission_key,application_id,accepted_year,payload_hash) VALUES (${orgA},${randomUUID()},${appIds[0]},2027,'replacement')`,
            );
          });
        } catch (error) {
          replacement = error;
        }
        expect(messages(replacement)).toContain("duplicate key");
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  });

  it("grants no browser or PUBLIC access and keeps receipts behind RLS with no policies", async () => {
    for (const role of ["anon", "authenticated", "rls_client"]) {
      for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
        const rows = await dbAdmin.execute<{ allowed: boolean }>(
          sql`SELECT has_table_privilege(${role},'public.public_application_submission_receipts',${privilege}) AS allowed`,
        );
        expect(rows[0].allowed, `${role} must not have ${privilege} on receipts`).toBe(false);
      }
      for (const column of ["submission_key", "payload_hash"]) {
        const rows = await dbAdmin.execute<{ allowed: boolean }>(
          sql`SELECT has_column_privilege(${role},'public.public_application_submission_receipts',${column},'SELECT') AS allowed`,
        );
        expect(rows[0].allowed).toBe(false);
      }
    }
    const permissions = await dbAdmin.execute<{ public_grants: number; policies: number; rls: boolean }>(
      sql`SELECT (SELECT count(*)::int FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) WHERE grantee=0) AS public_grants, (SELECT count(*)::int FROM pg_policy WHERE polrelid=c.oid) AS policies, c.relrowsecurity AS rls FROM pg_class c WHERE c.oid='public.public_application_submission_receipts'::regclass`,
    );
    expect(permissions[0]).toMatchObject({ public_grants: 0, policies: 0, rls: true });
    const appColumns = await dbAdmin.execute<{ column_name: string }>(
      sql`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='applications' AND column_name IN ('public_submission_key','public_submission_hash')`,
    );
    expect(appColumns).toHaveLength(0);
  });
});
