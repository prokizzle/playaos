import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

import { dbAdmin } from "../client";
import { randomUUID } from "node:crypto";

const transport = vi.hoisted(() => ({
  execute: vi.fn(),
  transaction: vi.fn(),
  remove: vi.fn(),
  deleteUser: vi.fn(),
  logError: vi.fn(),
}));
vi.mock("server-only", () => ({}));
// The production domain's package import is mocked; the fixture uses ../client's real source DB.
vi.mock("@playa-os/db/client", () => ({ dbAdmin: transport }));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: () => ({
    storage: { from: () => ({ remove: transport.remove }) },
    auth: { admin: { deleteUser: transport.deleteUser } },
  }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: transport.logError }));

import { deleteOwnAccount } from "../../../portal-data/src/members/delete-account";

const localDb = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL ?? "").hostname);
  } catch {
    return false;
  }
})();
const ROLLBACK = "__cleanup_fixture_rollback__";
function chain(error: unknown): string {
  return error instanceof Error ? `${error.message} ${chain(error.cause)}` : String(error);
}

describe.skipIf(!localDb)("actual global deletion cleanup SQL (local integration)", () => {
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
          await tx.execute(sql`INSERT INTO auth.users (id) VALUES (${account})`);
          await tx.execute(
            sql`INSERT INTO public.organizations (id, name, slug) VALUES (${org}, 'Deletion fixture', ${randomUUID()})`,
          );
          await tx.execute(sql`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, first_name, last_name, email, role, status)
        VALUES (${profile}, ${org}, ${account}, ${randomUUID().slice(0, 12)}, 'Fixture', 'Member', 'fixture@invalid.example', 'member', 'active')`);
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
