// @vitest-environment node

/**
 * playa-0i3qp.11.5.10 merge 1: admin import needs no flag of its own. createAdminMember writes the
 * import year's annual row through writeParticipation, whose writeAnnualMirror sets
 * playaos.legacy_mirror, so the legacy annual write guard logs nothing for it.
 *
 * The member's email matches a provisioned global account, so the import links it and never calls
 * Supabase Auth. Runs only under `pnpm test:rls` (REQUIRE_RLS_TESTS plus a local DATABASE_URL).
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

const databaseUrl = process.env.DATABASE_URL;
const requested = !!process.env.REQUIRE_RLS_TESTS;
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("REQUIRE_RLS_TESTS needs DATABASE_URL pointing at an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const { createAdminMember } = await import("./admin-import");

const YEAR = 2062;
const ids = { org: randomUUID(), admin: randomUUID(), account: randomUUID() };
const email = `legacy-audit-${ids.account}@example.com`;

function sql() {
  if (!client) throw new Error("no database");
  return client;
}

describe.skipIf(!client)("admin import and the legacy annual write guard (integration)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      // Seed flagged so the fixture leaves no audit rows of its own.
      await tx`SELECT set_config('playaos.legacy_mirror', 'on', true)`;
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${ids.org}, 'Legacy audit import', ${`legacy-audit-${ids.org.slice(0, 8)}`})`;
      await tx`INSERT INTO public.camp_years (year, org_id, status) VALUES (${YEAR}, ${ids.org}, 'active')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.admin}, ${ids.org}, ${ids.admin.slice(-12)}, 'admin', 'active')`;
      await tx`INSERT INTO auth.users (id, email) VALUES (${ids.account}, ${email})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`SELECT set_config('playaos.legacy_mirror', 'on', true)`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_annual_write_audit WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.account}`;
    });
    await client.end();
  });

  it("writes the import year's annual row and leaves no audit row", async () => {
    const profileId = await createAdminMember(
      { orgId: ids.org, profileId: ids.admin },
      { firstName: "Legacy", lastName: "Audit", email, role: "member", status: "active" },
      { attendingThisYear: true, year: YEAR },
    );

    const annual = await sql()<{ attendance_response: string | null }[]>`
      SELECT attendance_response FROM public.member_camp_years
       WHERE org_id = ${ids.org} AND user_id = ${profileId} AND year = ${YEAR}`;
    expect(annual).toEqual([{ attendance_response: "attending" }]);
    const audit = await sql()`SELECT id FROM public.legacy_annual_write_audit WHERE org_id = ${ids.org}`;
    expect(audit).toHaveLength(0);
  });
});
