import { sql } from "drizzle-orm";
import postgres from "postgres";
import { describe, expect, it, vi } from "vitest";

import { backfillCanonicalEvents } from "../../../../scripts/backfill-canonical-events";
import { randomUUID } from "node:crypto";

const transport = vi.hoisted(() => ({
  execute: vi.fn(),
  transaction: vi.fn(),
  remove: vi.fn(),
  deleteUser: vi.fn(),
  logError: vi.fn(),
}));
vi.mock("server-only", () => ({}));
// The production domain's package import is mocked. `@playa-os/db/client` and `../client` resolve to
// the same source file (playa-0i3qp.11.51), so the mock covers both; the fixture takes the real
// client through importActual.
vi.mock("@playa-os/db/client", () => ({ dbAdmin: transport }));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: () => ({
    storage: { from: () => ({ remove: transport.remove }) },
    auth: { admin: { deleteUser: transport.deleteUser } },
  }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: transport.logError }));

import { deleteOwnAccount } from "../../../portal-data/src/members/delete-account";
import { fixtureOrgReport } from "./backfill-org-report";

const { dbAdmin } = await vi.importActual<typeof import("../client")>("../client");

const localDb = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL ?? "").hostname);
  } catch {
    return false;
  }
})();
const backfillTestRequested = process.env.REQUIRE_CANONICAL_EVENT_BACKFILL_TESTS === "1";
const ROLLBACK = "__cleanup_fixture_rollback__";
function chain(error: unknown): string {
  return error instanceof Error ? `${error.message} ${chain(error.cause)}` : String(error);
}

describe.skipIf(!localDb)("actual global deletion cleanup SQL (local integration)", () => {
  it.skipIf(!backfillTestRequested)(
    "does not restore deleted RSVP details when the canonical backfill is rerun",
    async () => {
      const databaseUrl = process.env.DATABASE_URL;
      if (!databaseUrl) throw new Error("DATABASE_URL must point at the isolated local Supabase database");
      const client = postgres(databaseUrl, { max: 2, prepare: false });
      const account = randomUUID();
      const profile = randomUUID();
      const org = randomUUID();
      const event = randomUUID();
      const rsvp = randomUUID();

      transport.execute.mockImplementation((query) => dbAdmin.execute(query));
      transport.transaction.mockImplementation((run) => dbAdmin.transaction((tx) => run(tx)));
      transport.remove.mockResolvedValue({ error: null });
      transport.deleteUser.mockImplementation(async (id) => {
        await dbAdmin.transaction(async (tx) => {
          await tx.execute(sql`SELECT set_config('playaos.deleting_account', '', true)`);
          await tx.execute(sql`DELETE FROM auth.users WHERE id = ${id}`);
        });
        return { error: null };
      });

      try {
        await dbAdmin.execute(sql`INSERT INTO auth.users (id) VALUES (${account})`);
        await dbAdmin.execute(sql`INSERT INTO public.organizations (id, name, slug)
        VALUES (${org}, 'Backfill deletion fixture', ${randomUUID()})`);
        await dbAdmin.execute(sql`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES (${profile}, ${org}, ${account}, ${randomUUID().slice(0, 12)}, 'member', 'active')`);
        await dbAdmin.execute(sql`INSERT INTO public.summer_camp_events (
        id, org_id, name, year, start_date, end_date, is_active
      ) VALUES (${event}, ${org}, 'Deleted RSVP event', 2036, '2036-06-12', '2036-06-14', false)`);
        await dbAdmin.execute(sql`INSERT INTO public.summer_camp_rsvps (
        id, org_id, user_id, event_id, status, notes, dietary_restrictions, nights_attending, is_day_trip_only
      ) VALUES (${rsvp}, ${org}, ${profile}, ${event}, 'confirmed', 'private lodging note', 'peanuts', '["2036-06-12"]'::jsonb, false)`);
        await dbAdmin.execute(sql`UPDATE public.summer_camp_rsvps SET amount_paid = 42.50 WHERE id = ${rsvp}`);

        await backfillCanonicalEvents(client, true);
        expect(
          await client`SELECT dietary_restrictions FROM public.event_participations
        WHERE org_id = ${org} AND id = ${rsvp}`,
        ).toEqual([{ dietary_restrictions: ["peanuts"] }]);
        expect(
          await client`SELECT notes FROM public.work_weekend_participation_details
        WHERE org_id = ${org} AND participation_id = ${rsvp}`,
        ).toEqual([{ notes: "private lodging note" }]);

        await deleteOwnAccount(account);
        expect(
          await client`SELECT status, notes, dietary_restrictions, nights_attending, is_day_trip_only, amount_paid::text
        FROM public.summer_camp_rsvps WHERE org_id = ${org} AND id = ${rsvp}`,
        ).toEqual([
          {
            status: "confirmed",
            notes: null,
            dietary_restrictions: null,
            nights_attending: [],
            is_day_trip_only: false,
            amount_paid: "42.50",
          },
        ]);
        const rerun = await backfillCanonicalEvents(client, true);
        // This org's slice: the run scans every org on the shared stack (playa-0i3qp.11.80).
        expect(fixtureOrgReport(rerun, org).mappings.summer_camp_rsvps).toMatchObject({ excluded: 1 });
        expect(
          await client`SELECT status FROM public.event_migration_mappings
        WHERE source_table = 'summer_camp_rsvps' AND org_id = ${org} AND source_key = ${rsvp}`,
        ).toEqual([{ status: "excluded" }]);

        expect(
          await client`SELECT status, dietary_restrictions FROM public.event_participations
        WHERE org_id = ${org} AND id = ${rsvp}`,
        ).toEqual([{ status: "confirmed", dietary_restrictions: null }]);
        expect(
          await client`SELECT 1 FROM public.work_weekend_participation_details
        WHERE org_id = ${org} AND participation_id = ${rsvp}`,
        ).toEqual([]);
      } finally {
        await dbAdmin.transaction(async (tx) => {
          await tx.execute(sql`DELETE FROM public.account_deletions WHERE supabase_user_id = ${account}`);
          await tx.execute(sql`DELETE FROM public.event_migration_mappings WHERE org_id = ${org}`);
          await tx.execute(sql`DELETE FROM public.event_participations WHERE org_id = ${org}`);
          await tx.execute(sql`DELETE FROM public.events WHERE org_id = ${org}`);
          await tx.execute(sql`DELETE FROM public.summer_camp_rsvps WHERE org_id = ${org}`);
          await tx.execute(sql`DELETE FROM public.summer_camp_events WHERE org_id = ${org}`);
          await tx.execute(sql`DELETE FROM public.profiles WHERE org_id = ${org}`);
          await tx.execute(sql`DELETE FROM auth.users WHERE id = ${account}`);
          await tx.execute(sql`DELETE FROM public.organizations WHERE id = ${org}`);
        });
        await client.end();
      }
    },
  );

  it.each(["success", "lost_response", "later_commit"])(
    "preserves history and durably finalizes Auth deletion (%s)",
    async (outcome) => {
      await expect(
        dbAdmin.transaction(async (tx) => {
          const account = randomUUID();
          const profile = randomUUID();
          const org = randomUUID();
          const payment = randomUUID();
          const dues = randomUUID();
          const document = randomUUID();
          const signature = randomUUID();
          const event = randomUUID();
          const participation = randomUUID();
          await tx.execute(sql`INSERT INTO auth.users (id) VALUES (${account})`);
          await tx.execute(
            sql`INSERT INTO public.organizations (id, name, slug) VALUES (${org}, 'Deletion fixture', ${randomUUID()})`,
          );
          await tx.execute(sql`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, first_name, last_name, email, role, status)
        VALUES (${profile}, ${org}, ${account}, ${randomUUID().slice(0, 12)}, 'Fixture', 'Member', 'fixture@invalid.example', 'member', 'active')`);
          await tx.execute(sql`INSERT INTO public.events (id, org_id, slug, name)
        VALUES (${event}, ${org}, ${`deletion-${event}`}, 'Deletion event')`);
          await tx.execute(sql`INSERT INTO public.event_participations (
        id, org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date, dietary_restrictions
      ) VALUES (
        ${participation}, ${org}, ${event}, ${profile}, 'confirmed', 'attending', '2026-08-20', '2026-08-30', ARRAY['peanuts']
      )`);
          await tx.execute(sql`INSERT INTO public.camp_participation_details (
        org_id, event_id, participation_id, ticket_confirmation_number, vehicle_pass_confirmation, ticket_notes, arrival_time
      ) VALUES (
        ${org}, ${event}, ${participation}, 'SENSITIVE-TICKET', 'SENSITIVE-PASS', 'Personal ticket notes', '08:00'
      )`);
          await tx.execute(sql`INSERT INTO public.work_weekend_participation_details (
        org_id, event_id, participation_id, notes, amount_paid
      ) VALUES (${org}, ${event}, ${participation}, 'Personal weekend note', 42.50)`);
          await tx.execute(
            sql`INSERT INTO public.payments (id, org_id, user_id, amount) VALUES (${payment}, ${org}, ${profile}, 20)`,
          );
          await tx.execute(sql`INSERT INTO public.dues_payments (id, org_id, user_id, payment_id, year, description, price, total)
        VALUES (${dues}, ${org}, ${profile}, ${payment}, 2026, 'Fixture dues', 20, 20)`);
          await tx.execute(sql`INSERT INTO public.documents (id, org_id, name, document_type, year)
        VALUES (${document}, ${org}, 'Fixture contract', 'culture_contract', 2026)`);
          await tx.execute(
            sql`INSERT INTO storage.buckets (id, name) VALUES ('signed-pdfs', 'signed-pdfs') ON CONFLICT (id) DO NOTHING`,
          );
          const retainedPath = `${org}/${document}/${signature}.pdf`;
          await tx.execute(sql`INSERT INTO storage.objects (bucket_id, name, owner, owner_id)
        VALUES ('signed-pdfs', ${retainedPath}, ${account}, ${account})`);
          await tx.execute(sql`INSERT INTO public.document_signatures (id, org_id, user_id, document_id, signer_name, signed_pdf_path)
        VALUES (${signature}, ${org}, ${profile}, ${document}, 'Fixture Member', ${retainedPath})`);
          transport.execute.mockImplementation((query) => tx.execute(query));
          transport.transaction.mockImplementation((run) => run(tx));
          transport.remove.mockResolvedValue({ error: null });
          transport.deleteUser.mockImplementation(async (id) => {
            // Fake platform transport: evaluate GoTrue's real FK actions, never call a live HTTP endpoint.
            await tx.execute(sql`SELECT set_config('playaos.deleting_account', '', true)`);
            if (outcome === "later_commit") return { error: new Error("Response lost before commit") };
            await tx.execute(sql`DELETE FROM auth.users WHERE id = ${id}`);
            return { error: outcome === "lost_response" ? new Error("Response lost after commit") : null };
          });
          try {
            if (outcome === "later_commit") {
              await expect(deleteOwnAccount(account)).rejects.toThrow("Retry while signed in");
              const pending = await tx.execute(
                sql`SELECT status FROM public.account_deletions WHERE supabase_user_id = ${account}`,
              );
              expect(pending[0]?.status).toBe("auth_pending");
              await tx.execute(sql`DELETE FROM auth.users WHERE id = ${account}`);
            } else expect(await deleteOwnAccount(account)).toEqual({ deleted: true, membershipsRemoved: 1 });
            const marker = await tx.execute(
              sql`SELECT status, completed_at FROM public.account_deletions WHERE supabase_user_id = ${account}`,
            );
            expect(marker[0]?.status).toBe("completed");
            expect(marker[0]?.completed_at).not.toBeNull();
          } catch (failure) {
            throw new Error(
              `Production cleanup failed: ${transport.logError.mock.calls.map(([error]) => chain(error)).join(" | ")}`,
              { cause: failure },
            );
          }
          const retained = await tx.execute<{
            name: string;
            email: string | null;
            status: string;
            supabase_user_id: string | null;
          }>(sql`
        SELECT name, email, status, supabase_user_id FROM public.profiles WHERE id = ${profile}`);
          expect(retained[0]).toMatchObject({
            name: "Deleted account",
            email: null,
            status: "inactive",
            supabase_user_id: null,
          });
          const history =
            await tx.execute(sql`SELECT d.user_id, s.user_id AS signer_profile_id FROM public.dues_payments d
        JOIN public.document_signatures s ON s.user_id = d.user_id WHERE d.id = ${dues} AND s.id = ${signature}`);
          expect(history).toHaveLength(1);
          expect(history[0]).toMatchObject({ user_id: profile, signer_profile_id: profile });
          const retainedParticipation = await tx.execute(sql`SELECT status, attendance_response, arrival_date,
            departure_date, dietary_restrictions FROM public.event_participations
            WHERE org_id = ${org} AND id = ${participation}`);
          expect(retainedParticipation[0]).toMatchObject({
            status: "confirmed",
            attendance_response: null,
            arrival_date: null,
            departure_date: null,
            dietary_restrictions: null,
          });
          expect(
            await tx.execute(sql`SELECT 1 FROM public.camp_participation_details
            WHERE org_id = ${org} AND participation_id = ${participation}`),
          ).toHaveLength(0);
          expect(
            await tx.execute(sql`SELECT 1 FROM public.work_weekend_participation_details
            WHERE org_id = ${org} AND participation_id = ${participation}`),
          ).toHaveLength(0);
          const retainedBlob = await tx.execute(
            sql`SELECT owner, owner_id FROM storage.objects WHERE bucket_id = 'signed-pdfs' AND name = ${retainedPath}`,
          );
          expect(retainedBlob).toHaveLength(1);
          expect(retainedBlob[0]).toMatchObject({ owner: null, owner_id: null });
          expect(await tx.execute(sql`SELECT id FROM auth.users WHERE id = ${account}`)).toHaveLength(0);
          throw new Error(ROLLBACK);
        }),
      ).rejects.toThrow(ROLLBACK);
    },
  );
  it("does not finalize a marker before personal cleanup commits", async () => {
    await expect(
      dbAdmin.transaction(async (tx) => {
        const account = randomUUID();
        await tx.execute(sql`INSERT INTO auth.users (id) VALUES (${account})`);
        await tx.execute(sql`INSERT INTO public.account_deletions (supabase_user_id) VALUES (${account})`);
        await tx.execute(sql`DELETE FROM auth.users WHERE id = ${account}`);
        const marker = await tx.execute(
          sql`SELECT status, completed_at FROM public.account_deletions WHERE supabase_user_id = ${account}`,
        );
        expect(marker[0]).toMatchObject({ status: "pending", completed_at: null });
        throw new Error(ROLLBACK);
      }),
    ).rejects.toThrow(ROLLBACK);
  });
});
