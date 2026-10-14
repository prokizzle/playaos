import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";

describe.skipIf(!process.env.DATABASE_URL)("broadcast dispatch configuration (integration)", () => {
  it("registers a disabled queue invoker for deliberate deployment activation", async () => {
    const rows = await dbAdmin.execute(
      sql`SELECT active, command FROM cron.job WHERE jobname = 'process-broadcast_preparation'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      active: false,
      command: "SELECT public._invoke_queue_worker('broadcast_preparation')",
    });
  });

  it("reports disabled preparation before accepting any queued work", async () => {
    const rows = await dbAdmin.execute(sql`SELECT public.is_broadcast_preparation_enabled() AS enabled`);
    expect(rows[0]?.enabled).toBe(false);
  });

  it("is callable only by the service role", async () => {
    const rows = await dbAdmin.execute(sql`
      SELECT has_function_privilege('anon', 'public.get_broadcast_job_dispatch_config()', 'EXECUTE') AS anon,
        has_function_privilege('authenticated', 'public.get_broadcast_job_dispatch_config()', 'EXECUTE') AS authenticated,
        has_function_privilege('service_role', 'public.get_broadcast_job_dispatch_config()', 'EXECUTE') AS service,
        has_function_privilege('anon', 'public.is_broadcast_preparation_enabled()', 'EXECUTE') AS readiness_anon,
        has_function_privilege('authenticated', 'public.is_broadcast_preparation_enabled()', 'EXECUTE') AS readiness_authenticated,
        has_function_privilege('service_role', 'public.is_broadcast_preparation_enabled()', 'EXECUTE') AS readiness_service
    `);
    expect(rows[0]).toMatchObject({
      anon: false,
      authenticated: false,
      service: true,
      readiness_anon: false,
      readiness_authenticated: false,
      readiness_service: true,
    });
  });

  it.each(["anon", "authenticated"])("denies %s before accessing Vault", async (role) => {
    try {
      await dbAdmin.transaction(async (tx) => {
        await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
        await tx.execute(sql`SELECT public.get_broadcast_job_dispatch_config()`);
        throw new Error("unexpected-access");
      });
      throw new Error("unexpected-success");
    } catch (error) {
      let current: unknown = error;
      const messages: string[] = [];
      while (current instanceof Error) {
        messages.push(current.message);
        current = current.cause;
      }
      expect(messages.join(" ")).toContain("permission denied for function get_broadcast_job_dispatch_config");
    }
  });

  it.each([true, false])("accepts enabled dispatch only with credentials (configured: %s)", async (configured) => {
    const rollback = new Error("rollback-readiness-fixture");
    try {
      await dbAdmin.transaction(async (tx) => {
        await tx.execute(
          sql`DELETE FROM vault.secrets WHERE name IN ('broadcast_job_api_url', 'broadcast_job_dispatch_key', 'api_base_url', 'scheduled_jobs_key')`,
        );
        await tx.execute(
          sql`SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = 'process-broadcast_preparation'), active := true)`,
        );
        if (configured) {
          await tx.execute(
            sql`SELECT vault.create_secret(E' \t\nhttps://api.example.test\r\n ', 'broadcast_job_api_url')`,
          );
          await tx.execute(
            sql`SELECT vault.create_secret('test-only-readiness-key-with-more-than-32-chars', 'broadcast_job_dispatch_key')`,
          );
        }
        const rows = await tx.execute(sql`SELECT public.is_broadcast_preparation_enabled() AS enabled`);
        expect(rows[0]?.enabled).toBe(configured);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  });

  it("resolves dedicated aliases without writing or enabling shared cron credentials", async () => {
    const rollback = new Error("rollback-fixture");
    try {
      await dbAdmin.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT vault.create_secret(E' \t\nhttps://api.example.test\r\n ', 'broadcast_job_api_url')`,
        );
        await tx.execute(
          sql`SELECT vault.create_secret(E' \n test-only-dispatch-key-with-more-than-32-chars\r\n', 'broadcast_job_dispatch_key')`,
        );
        const rows = await tx.execute(sql`SELECT public.get_broadcast_job_dispatch_config() AS config`);
        expect(rows[0]?.config).toEqual({
          apiBaseUrl: "https://api.example.test",
          key: "test-only-dispatch-key-with-more-than-32-chars",
        });
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  });
});
