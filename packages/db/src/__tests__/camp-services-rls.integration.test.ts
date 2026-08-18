/**
 * Runtime RLS for camp_services (PLA-1032).
 *
 * SELECT is org-scoped via current_org_id(). Writes are SELECT-only for
 * authenticated / rls_client — mutations go through dbAdmin.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin, dbRls } from "../client";
import { buildRlsToken } from "../rls";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const SUFFIX = "pla1032_camp_services";

describe.skipIf(!hasRls)("camp_services RLS — org isolation (integration)", () => {
  let orgAId: string;
  let orgBId: string;
  let serviceAId: string;
  let serviceBId: string;
  const userAId = randomUUID();
  const userBId = randomUUID();

  beforeAll(async () => {
    const orgARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES ('PLA-1032 Org A', ${`camp-svc-a-${SUFFIX}`})
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgAId = orgARows[0].id;

    const orgBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES ('PLA-1032 Org B', ${`camp-svc-b-${SUFFIX}`})
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgBId = orgBRows[0].id;

    for (const [userId, label] of [
      [userAId, "a"],
      [userBId, "b"],
    ] as const) {
      await dbAdmin.execute(sql`
        INSERT INTO auth.users (id, email)
        VALUES (${userId}, ${`${label}+${SUFFIX}@example.com`})
        ON CONFLICT (id) DO NOTHING
      `);
    }

    const serviceARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO camp_services (org_id, slug, name)
      VALUES (${orgAId}, ${`kitchen-${SUFFIX}`}, 'Kitchen A')
      ON CONFLICT (org_id, slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    serviceAId = serviceARows[0].id;

    const serviceBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO camp_services (org_id, slug, name)
      VALUES (${orgBId}, ${`kitchen-${SUFFIX}`}, 'Kitchen B')
      ON CONFLICT (org_id, slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    serviceBId = serviceBRows[0].id;
  });

  afterAll(async () => {
    if (serviceAId) await dbAdmin.execute(sql`DELETE FROM camp_services WHERE id = ${serviceAId}`);
    if (serviceBId) await dbAdmin.execute(sql`DELETE FROM camp_services WHERE id = ${serviceBId}`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id IN (${userAId}, ${userBId})`);
    if (orgAId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgAId}`);
    if (orgBId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgBId}`);
  });

  it("same-org SELECT returns the row", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const rows = await dbRls.rls(token, (tx) => tx.execute(sql`SELECT id FROM camp_services WHERE id = ${serviceAId}`));
    expect(rows.length).toBe(1);
    expect(rows[0]?.id).toBe(serviceAId);
  });

  it("cross-org SELECT is blocked by RLS", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const rows = await dbRls.rls(token, (tx) => tx.execute(sql`SELECT id FROM camp_services WHERE id = ${serviceBId}`));
    expect(rows.length).toBe(0);
  });

  it("authenticated cannot insert a service for another org", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    let denied = false;
    try {
      await dbRls.rls(token, (tx) =>
        tx.execute(sql`
          INSERT INTO camp_services (org_id, slug, name)
          VALUES (${orgBId}, ${`cross-${SUFFIX}`}, 'Cross')
        `),
      );
    } catch {
      denied = true;
    }
    expect(denied).toBe(true);
  });

  it("RLS is enabled on camp_services", async () => {
    const rows = await dbAdmin.execute<{ relrowsecurity: boolean }>(sql`
      SELECT relrowsecurity FROM pg_class WHERE relname = 'camp_services'
    `);
    expect(rows[0]?.relrowsecurity).toBe(true);
  });

  it("deleting a service nulls service_id and leaves org_id", async () => {
    const typeRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO shift_types (org_id, name, service_id)
      VALUES (${orgAId}, ${`prep-${SUFFIX}`}, ${serviceAId})
      RETURNING id
    `);
    const typeId = typeRows[0].id;

    await dbAdmin.execute(sql`DELETE FROM camp_services WHERE id = ${serviceAId}`);
    serviceAId = "";

    const remaining = await dbAdmin.execute<{ org_id: string; service_id: string | null }>(sql`
      SELECT org_id, service_id FROM shift_types WHERE id = ${typeId}
    `);
    expect(remaining[0]?.org_id).toBe(orgAId);
    expect(remaining[0]?.service_id).toBeNull();

    await dbAdmin.execute(sql`DELETE FROM shift_types WHERE id = ${typeId}`);
  });
});
