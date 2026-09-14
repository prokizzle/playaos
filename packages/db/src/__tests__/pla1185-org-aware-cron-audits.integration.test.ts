/**
 * PLA-1185 — runtime check that the per-camp cron audit functions execute.
 *
 * The migration moves cron_application_audit() and cron_webhook_alerts() to
 * `search_path = ''`. Both re-raise after logging, so a name that fails to
 * resolve would turn a live daily run into a failure, and no text assertion can
 * prove every name resolves. This suite calls both functions against the
 * migrated schema and reads the WARNINGs they emit.
 *
 * Everything runs in one transaction that is always rolled back. Nothing seeded
 * here survives.
 *
 * Runs only under `pnpm test:rls`, which sets REQUIRE_RLS_TESTS and points
 * DATABASE_URL at the local stack. The suite writes rows, so a plain `pnpm test`
 * must not run it against whatever DATABASE_URL happens to be in the environment.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const databaseUrl = process.env.DATABASE_URL;
const hasDb = !!databaseUrl;
const requireRlsTests = !!process.env.REQUIRE_RLS_TESTS;

if (requireRlsTests && !hasDb) {
  throw new Error(
    "REQUIRE_RLS_TESTS is set but DATABASE_URL is not. scripts/test-rls.sh must provision a database " +
      "before running this suite — a silent skip would report success having verified nothing.",
  );
}

const ROLLBACK = "__pla1185_rollback__";
const CAMP_A = "11851185-0000-4000-8000-00000000000a";
const CAMP_B = "11851185-0000-4000-8000-00000000000b";

// Camp A: one application with a confirmed future booking (healthy), one with
// none, and one whose only booking is recorded under Camp B — which must not
// count. Camp B: one application with none, one whose confirmed booking has
// already ended, and one whose future booking is cancelled — all three count.
// Failed webhooks for two providers across both camps, one outside the 6h
// window, and one not failed.
const SEED_SQL = `
  INSERT INTO public.organizations (id, name, slug) VALUES
    ('${CAMP_A}', 'PLA-1185 Camp A', 'pla1185-it-camp-a'),
    ('${CAMP_B}', 'PLA-1185 Camp B', 'pla1185-it-camp-b');

  INSERT INTO public.profiles (id, email, referral_code, org_id) VALUES
    ('11851185-0001-4000-8000-000000000001', 'a1@pla1185.test', 'PLA1185IT1', '${CAMP_A}'),
    ('11851185-0001-4000-8000-000000000002', 'a2@pla1185.test', 'PLA1185IT2', '${CAMP_A}'),
    ('11851185-0001-4000-8000-000000000003', 'a3@pla1185.test', 'PLA1185IT3', '${CAMP_A}'),
    ('11851185-0001-4000-8000-000000000004', 'b1@pla1185.test', 'PLA1185IT4', '${CAMP_B}'),
    ('11851185-0001-4000-8000-000000000005', 'b2@pla1185.test', 'PLA1185IT5', '${CAMP_B}'),
    ('11851185-0001-4000-8000-000000000006', 'b3@pla1185.test', 'PLA1185IT6', '${CAMP_B}');

  INSERT INTO public.interviewers (id, org_id, user_id) VALUES
    ('11851185-0002-4000-8000-000000000001', '${CAMP_A}', '11851185-0001-4000-8000-000000000001'),
    ('11851185-0002-4000-8000-000000000002', '${CAMP_B}', '11851185-0001-4000-8000-000000000004');
  INSERT INTO public.booking_links (id, org_id, slug) VALUES
    ('11851185-0003-4000-8000-000000000001', '${CAMP_A}', 'pla1185-it-link'),
    ('11851185-0003-4000-8000-000000000002', '${CAMP_B}', 'pla1185-it-link-b');

  INSERT INTO public.applications (id, org_id, user_id, year, status) VALUES
    ('11851185-0004-4000-8000-000000000001', '${CAMP_A}', '11851185-0001-4000-8000-000000000001', 2026, 'interview_scheduled'),
    ('11851185-0004-4000-8000-000000000002', '${CAMP_A}', '11851185-0001-4000-8000-000000000002', 2026, 'interview_scheduled'),
    ('11851185-0004-4000-8000-000000000003', '${CAMP_A}', '11851185-0001-4000-8000-000000000003', 2026, 'interview_scheduled'),
    ('11851185-0004-4000-8000-000000000004', '${CAMP_B}', '11851185-0001-4000-8000-000000000004', 2026, 'interview_scheduled'),
    ('11851185-0004-4000-8000-000000000005', '${CAMP_B}', '11851185-0001-4000-8000-000000000005', 2026, 'interview_scheduled'),
    ('11851185-0004-4000-8000-000000000006', '${CAMP_B}', '11851185-0001-4000-8000-000000000006', 2026, 'interview_scheduled');

  INSERT INTO public.interview_bookings
    (application_id, booking_link_id, interviewer_id, candidate_email, candidate_name, candidate_timezone,
     starts_at, ends_at, status, org_id)
  VALUES
    ('11851185-0004-4000-8000-000000000001', '11851185-0003-4000-8000-000000000001', '11851185-0002-4000-8000-000000000001',
     'a1@pla1185.test', 'A One', 'UTC', now() + interval '1 day', now() + interval '1 day 30 minutes', 'confirmed', '${CAMP_A}'),
    ('11851185-0004-4000-8000-000000000003', '11851185-0003-4000-8000-000000000001', '11851185-0002-4000-8000-000000000001',
     'a3@pla1185.test', 'A Three', 'UTC', now() + interval '1 day', now() + interval '1 day 30 minutes', 'confirmed', '${CAMP_B}'),
    ('11851185-0004-4000-8000-000000000005', '11851185-0003-4000-8000-000000000002', '11851185-0002-4000-8000-000000000002',
     'b2@pla1185.test', 'B Two', 'UTC', now() - interval '2 days', now() - interval '2 days' + interval '30 minutes', 'confirmed', '${CAMP_B}'),
    ('11851185-0004-4000-8000-000000000006', '11851185-0003-4000-8000-000000000002', '11851185-0002-4000-8000-000000000002',
     'b3@pla1185.test', 'B Three', 'UTC', now() + interval '1 day', now() + interval '1 day 30 minutes', 'cancelled', '${CAMP_B}');

  INSERT INTO public.webhook_logs (org_id, provider, event_type, payload, processing_status, created_at) VALUES
    ('${CAMP_A}', 'givebutter', 'test', '{}', 'failed', now() - interval '1 hour'),
    ('${CAMP_A}', 'givebutter', 'test', '{}', 'failed', now() - interval '2 hours'),
    ('${CAMP_A}', 'stripe', 'test', '{}', 'failed', now() - interval '1 hour'),
    ('${CAMP_B}', 'stripe', 'test', '{}', 'failed', now() - interval '1 hour'),
    ('${CAMP_B}', 'stripe', 'test', '{}', 'failed', now() - interval '7 hours'),
    ('${CAMP_B}', 'givebutter', 'test', '{}', 'processed', now() - interval '1 hour');
`;

const EXPECTED_AUDIT = [
  `cron:application-audit: camp pla1185-it-camp-a (org ${CAMP_A}): 2 desync'd applications (interview_scheduled with no future booking)`,
  `cron:application-audit: camp pla1185-it-camp-b (org ${CAMP_B}): 3 desync'd applications (interview_scheduled with no future booking)`,
];

const EXPECTED_WEBHOOKS = [
  `cron:webhook-alerts: camp pla1185-it-camp-a (org ${CAMP_A}): 2 givebutter webhook failures in last 6h`,
  `cron:webhook-alerts: camp pla1185-it-camp-a (org ${CAMP_A}): 1 stripe webhook failures in last 6h`,
  `cron:webhook-alerts: camp pla1185-it-camp-b (org ${CAMP_B}): 1 stripe webhook failures in last 6h`,
];

/** Other local data can produce warnings too; keep only the camps this suite seeded. */
function seeded(messages: string[]): string[] {
  return messages.filter((m) => m.includes("pla1185-it-"));
}

describe.skipIf(!hasDb || !requireRlsTests)("PLA-1185 per-camp cron audits (integration)", () => {
  const notices: string[] = [];
  const client = postgres(databaseUrl ?? "", { max: 1, onnotice: (n) => notices.push(n.message) });
  const captured = {
    audit: [] as string[],
    webhooks: [] as string[],
    auditSvc: [] as string[],
    webhooksSvc: [] as string[],
  };
  const config = { audit: [] as string[], webhooks: [] as string[] };
  const privileges = { anon: true, authenticated: true, serviceRole: false };

  beforeAll(async () => {
    try {
      await client.begin(async (tx) => {
        const procs = await tx<{ name: string; config: string[] | null }[]>`
          SELECT proname AS name, proconfig AS config FROM pg_proc
          WHERE oid IN ('public.cron_application_audit()'::regprocedure, 'public.cron_webhook_alerts()'::regprocedure)
        `;
        config.audit = procs.find((p) => p.name === "cron_application_audit")?.config ?? [];
        config.webhooks = procs.find((p) => p.name === "cron_webhook_alerts")?.config ?? [];

        await tx.unsafe(SEED_SQL);

        // Owner first (pg_cron runs the job as postgres), then service_role.
        notices.length = 0;
        await tx`SELECT public.cron_application_audit()`;
        captured.audit = notices.splice(0);
        await tx`SELECT public.cron_webhook_alerts()`;
        captured.webhooks = notices.splice(0);

        await tx`SET LOCAL ROLE service_role`;
        await tx`SELECT public.cron_application_audit()`;
        captured.auditSvc = notices.splice(0);
        await tx`SELECT public.cron_webhook_alerts()`;
        captured.webhooksSvc = notices.splice(0);
        await tx`RESET ROLE`;

        const [row] = await tx<{ anon: boolean; authenticated: boolean; service_role: boolean }[]>`
          SELECT
            has_function_privilege('anon', 'public.cron_webhook_alerts()', 'EXECUTE')
              OR has_function_privilege('anon', 'public.cron_application_audit()', 'EXECUTE') AS anon,
            has_function_privilege('authenticated', 'public.cron_webhook_alerts()', 'EXECUTE')
              OR has_function_privilege('authenticated', 'public.cron_application_audit()', 'EXECUTE') AS authenticated,
            has_function_privilege('service_role', 'public.cron_webhook_alerts()', 'EXECUTE')
              AND has_function_privilege('service_role', 'public.cron_application_audit()', 'EXECUTE') AS service_role
        `;
        privileges.anon = row.anon;
        privileges.authenticated = row.authenticated;
        privileges.serviceRole = row.service_role;

        throw new Error(ROLLBACK);
      });
    } catch (err) {
      if (!(err instanceof Error && err.message === ROLLBACK)) throw err;
    }
  });

  afterAll(async () => {
    await client.end();
  });

  it("the database carries the migrated definitions (empty search_path)", () => {
    // Without this, a stale local schema would make every assertion below fail for the wrong reason.
    expect(config.audit).toEqual(['search_path=""']);
    expect(config.webhooks).toEqual(['search_path=""']);
  });

  it("application audit warns once per camp, rejects a booking from another camp, and ignores ended or cancelled bookings", () => {
    expect(seeded(captured.audit)).toEqual(EXPECTED_AUDIT);
  });

  it("webhook alerts warn per camp and provider", () => {
    expect(seeded(captured.webhooks)).toEqual(EXPECTED_WEBHOOKS);
  });

  it("both run as service_role with the same output", () => {
    expect(seeded(captured.auditSvc)).toEqual(EXPECTED_AUDIT);
    expect(seeded(captured.webhooksSvc)).toEqual(EXPECTED_WEBHOOKS);
  });

  it("browser roles cannot execute either function", () => {
    expect(privileges).toEqual({ anon: false, authenticated: false, serviceRole: true });
  });
});
