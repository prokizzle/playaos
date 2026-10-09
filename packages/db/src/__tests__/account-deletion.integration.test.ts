import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { randomUUID } from "node:crypto";

// These fixtures must never be run against a remote database.
const localDb = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL ?? "").hostname);
  } catch {
    return false;
  }
})();
const ROLLBACK = "__account_deletion_test_rollback__";

async function fixture(
  run: (
    tx: Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0],
    account: string,
    profile: string,
    org: string,
  ) => Promise<void>,
) {
  return dbAdmin.transaction(async (tx) => {
    const account = randomUUID();
    const profile = randomUUID();
    const org = randomUUID();
    await tx.execute(sql`INSERT INTO auth.users (id) VALUES (${account})`);
    await tx.execute(
      sql`INSERT INTO public.organizations (id, name, slug) VALUES (${org}, 'Deletion test', ${randomUUID()})`,
    );
    await tx.execute(sql`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, first_name, last_name, role, status)
      VALUES (${profile}, ${org}, ${account}, ${randomUUID().slice(0, 12)}, 'Fixture', 'Member', 'admin', 'active')`);
    await tx.execute(
      sql`INSERT INTO public.account_deletions (supabase_user_id, profile_ids) VALUES (${account}, ARRAY[${profile}::uuid])`,
    );
    await run(tx, account, profile, org);
    throw new Error(ROLLBACK);
  });
}
function messages(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return `${error.message} ${messages(error.cause)}`;
}
async function denied(run: Parameters<typeof fixture>[0]) {
  try {
    await fixture(run);
  } catch (error) {
    expect(messages(error)).toContain("Account deletion is pending");
    return;
  }
  throw new Error("Pending account mutation unexpectedly succeeded");
}

describe.skipIf(!localDb)("global account deletion guards (local integration)", () => {
  it("rejects a new membership claim", async () => {
    await denied(async (tx, account, _profile, org) => {
      await tx.execute(sql`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code)
        VALUES (${randomUUID()}, ${org}, ${account}, ${randomUUID().slice(0, 12)})`);
    });
  });
  it("rejects claiming a camp owner slot", async () => {
    await denied(async (tx, account, _profile, org) => {
      await tx.execute(sql`UPDATE public.organizations SET owner_supabase_user_id = ${account} WHERE id = ${org}`);
    });
  });
  it("rejects ordinary profile mutations", async () => {
    await denied(async (tx, _account, profile) => {
      await tx.execute(sql`UPDATE public.profiles SET first_name = 'Restored PII' WHERE id = ${profile}`);
    });
  });
  it("rejects directly detaching a pending member's Auth identity", async () => {
    await denied(async (tx, account, profile) => {
      // Isolate identity detachment from the independent last-administrator guard.
      await tx.execute(sql`SELECT set_config('playaos.deleting_account', ${account}, true)`);
      await tx.execute(sql`UPDATE public.profiles SET role = 'member' WHERE id = ${profile}`);
      await tx.execute(sql`SELECT set_config('playaos.deleting_account', '', true)`);
      await tx.execute(sql`UPDATE public.profiles SET supabase_user_id = NULL WHERE id = ${profile}`);
    });
  });
  it("rejects reclaiming a completed tombstone with an unrelated Auth account", async () => {
    await denied(async (tx, account, profile) => {
      const unrelated = randomUUID();
      await tx.execute(sql`INSERT INTO auth.users (id) VALUES (${unrelated})`);
      await tx.execute(sql`SELECT set_config('playaos.deleting_account', ${account}, true)`);
      await tx.execute(sql`UPDATE public.profiles SET role = 'member', status = 'inactive' WHERE id = ${profile}`);
      await tx.execute(sql`SELECT set_config('playaos.deleting_account', '', true)`);
      await tx.execute(sql`DELETE FROM auth.users WHERE id = ${account}`);
      await tx.execute(
        sql`UPDATE public.account_deletions SET status = 'completed' WHERE supabase_user_id = ${account}`,
      );
      await tx.execute(sql`UPDATE public.profiles SET supabase_user_id = ${unrelated} WHERE id = ${profile}`);
    });
  });
  it("rejects new personal resources linked to a completed detached tombstone", async () => {
    await denied(async (tx, account, profile, org) => {
      await tx.execute(sql`SELECT set_config('playaos.deleting_account', ${account}, true)`);
      await tx.execute(sql`UPDATE public.profiles SET role = 'member', status = 'inactive' WHERE id = ${profile}`);
      await tx.execute(sql`SELECT set_config('playaos.deleting_account', '', true)`);
      await tx.execute(sql`DELETE FROM auth.users WHERE id = ${account}`);
      await tx.execute(
        sql`UPDATE public.account_deletions SET status = 'completed' WHERE supabase_user_id = ${account}`,
      );
      await tx.execute(sql`INSERT INTO public.profile_calendar_feed_tokens (org_id, profile_id, token)
        VALUES (${org}, ${profile}, ${randomUUID()})`);
    });
  });
  it("allows the deletion transaction and actual GoTrue FK detach without an internal bypass", async () => {
    await expect(
      fixture(async (tx, account, profile) => {
        await tx.execute(sql`SELECT set_config('playaos.deleting_account', ${account}, true)`);
        await tx.execute(
          sql`UPDATE public.profiles SET first_name = 'Deleted account', last_name = '', status = 'inactive' WHERE id = ${profile}`,
        );
        await tx.execute(sql`DELETE FROM public.global_accounts WHERE id = ${account}`);
        await tx.execute(sql`SELECT set_config('playaos.deleting_account', '', true)`);
        await tx.execute(sql`DELETE FROM auth.users WHERE id = ${account}`);
        const rows = await tx.execute<{ supabase_user_id: string | null }>(
          sql`SELECT supabase_user_id FROM public.profiles WHERE id = ${profile}`,
        );
        expect(rows[0]?.supabase_user_id).toBeNull();
      }),
    ).rejects.toThrow(ROLLBACK);
  });
  it("prevents the replacement administrator leaving while deletion is pending", async () => {
    await denied(async (tx, _account, _profile, org) => {
      const other = randomUUID();
      const otherProfile = randomUUID();
      await tx.execute(sql`INSERT INTO auth.users (id) VALUES (${other})`);
      await tx.execute(sql`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES (${otherProfile}, ${org}, ${other}, ${randomUUID().slice(0, 12)}, 'admin', 'active')`);
      await tx.execute(sql`UPDATE public.profiles SET status = 'inactive' WHERE id = ${otherProfile}`);
    });
  });
  it("serializes concurrent replacement-administrator departures", async () => {
    const accounts = [randomUUID(), randomUUID(), randomUUID()];
    const profiles = [randomUUID(), randomUUID(), randomUUID()];
    const org = randomUUID();
    try {
      await dbAdmin.transaction(async (tx) => {
        await tx.execute(
          sql`INSERT INTO public.organizations (id, name, slug) VALUES (${org}, 'Concurrent deletion fixture', ${randomUUID()})`,
        );
        for (const [index, account] of accounts.entries()) {
          await tx.execute(sql`INSERT INTO auth.users (id) VALUES (${account})`);
          await tx.execute(sql`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
            VALUES (${profiles[index]}, ${org}, ${account}, ${randomUUID().slice(0, 12)}, 'admin', 'active')`);
        }
        await tx.execute(sql`INSERT INTO public.account_deletions (supabase_user_id, profile_ids)
          VALUES (${accounts[0]}, ARRAY[${profiles[0]}::uuid])`);
      });
      let ready = 0;
      let release: () => void = () => {
        throw new Error("Barrier was not initialized");
      };
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      const results = await Promise.allSettled(
        profiles.slice(1).map((profile) =>
          dbAdmin.transaction(async (tx) => {
            // Both connections reach the update together; separate profile rows cannot serialize each other.
            ready += 1;
            if (ready === 2) release();
            await barrier;
            await tx.execute(sql`UPDATE public.profiles SET status = 'inactive' WHERE id = ${profile}`);
            // Keep the winning write uncommitted while the other connection checks its snapshot.
            await tx.execute(sql`SELECT pg_sleep(0.2)`);
          }),
        ),
      );
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      const rejection = results.find((result) => result.status === "rejected");
      expect(rejection?.status === "rejected" ? messages(rejection.reason) : "").toContain(
        "retain another active administrator",
      );
    } finally {
      // Only these freshly generated local fixtures are committed; erase them even on assertion failure.
      await dbAdmin.transaction(async (tx) => {
        await tx.execute(sql`DELETE FROM public.account_deletions WHERE supabase_user_id = ${accounts[0]}`);
        await tx.execute(sql`DELETE FROM public.profiles WHERE org_id = ${org}`);
        await tx.execute(sql`DELETE FROM public.organizations WHERE id = ${org}`);
        for (const account of accounts) await tx.execute(sql`DELETE FROM auth.users WHERE id = ${account}`);
      });
    }
  });
  it("blocks an imported service-owned photo after Auth detaches the profile", async () => {
    await denied(async (tx, account, profile, org) => {
      await tx.execute(sql`SELECT set_config('playaos.deleting_account', ${account}, true)`);
      await tx.execute(sql`UPDATE public.profiles SET supabase_user_id = NULL WHERE id = ${profile}`);
      await tx.execute(sql`SELECT set_config('playaos.deleting_account', '', true)`);
      await tx.execute(sql`INSERT INTO storage.objects (bucket_id, name)
        VALUES ('photos', ${`${org}/migration/profiles/${profile}/profilePhotoPath/late.png`})`);
    });
  });
  it("blocks a previously issued signed personal photo upload", async () => {
    await denied(async (tx, account, profile) => {
      await tx.execute(sql`INSERT INTO storage.objects (bucket_id, name, owner_id)
        VALUES ('photos', ${`${profile}/late-upload.png`}, ${account})`);
    });
  });
  it("blocks a service-owned signature upload into the pending member's retained namespace", async () => {
    await denied(async (tx, _account, profile, org) => {
      await tx.execute(
        sql`INSERT INTO storage.buckets (id, name) VALUES ('signature-images', 'signature-images') ON CONFLICT (id) DO NOTHING`,
      );
      await tx.execute(sql`INSERT INTO storage.objects (bucket_id, name)
        VALUES ('signature-images', ${`${org}/signatures/${profile}/late.png`})`);
    });
  });
  it("blocks uploads attributed through deprecated Storage owner metadata", async () => {
    await denied(async (tx, account) => {
      await tx.execute(sql`INSERT INTO storage.objects (bucket_id, name, owner)
        VALUES ('photos', ${`unrecognized-${randomUUID()}.png`}, ${account})`);
    });
  });
  it("denies browser access to the durable marker", async () => {
    await expect(
      dbAdmin.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL ROLE authenticated`);
        await tx.execute(sql`SELECT * FROM public.account_deletions`);
        throw new Error("Browser role unexpectedly read deletion markers");
      }),
    ).rejects.toThrow();
  });
});
