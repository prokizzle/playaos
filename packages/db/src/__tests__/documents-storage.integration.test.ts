import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const localDb = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL ?? "").hostname);
  } catch {
    return false;
  }
})();

describe.skipIf(!localDb)("document storage provisioning (local integration)", () => {
  it("provides a private bucket for the supported document upload types", async () => {
    const rows = await dbAdmin.execute<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(
      sql`SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = 'documents'`,
    );
    expect(rows[0]?.public).toBe(false);
    expect(Number(rows[0]?.file_size_limit)).toBe(104857600);
    expect(rows[0]?.allowed_mime_types).toContain("application/pdf");
    expect(rows[0]?.allowed_mime_types).toContain("video/quicktime");
  });

  it.each([
    { limit: 52428800, mimes: ["application/pdf", "image/png"], expected: 104857600 },
    { limit: null, mimes: null, expected: null },
    { limit: 209715200, mimes: ["application/pdf"], expected: 209715200 },
  ])(
    "repairs existing settings while preserving unlimited or larger limits ($limit)",
    async ({ limit, mimes, expected }) => {
      const migration = readFileSync(
        resolve(process.cwd(), "../../supabase/migrations/20261009000610_ensure_documents_storage_bucket.sql"),
        "utf8",
      );
      await expect(
        dbAdmin.transaction(async (tx) => {
          await tx.execute(sql`UPDATE storage.buckets SET public = true, file_size_limit = ${limit},
        allowed_mime_types = CASE WHEN ${mimes === null} THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(mimes ?? [])}::jsonb)) END WHERE id = 'documents'`);
          await tx.execute(sql.raw(migration));
          await tx.execute(sql.raw(migration));
          const rows = await tx.execute<{
            public: boolean;
            file_size_limit: number | null;
            allowed_mime_types: string[] | null;
          }>(sql`SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = 'documents'`);
          expect(rows[0]?.public).toBe(false);
          expect(rows[0]?.file_size_limit == null ? null : Number(rows[0].file_size_limit)).toBe(expected);
          if (mimes === null) expect(rows[0]?.allowed_mime_types).toBeNull();
          else {
            expect(rows[0]?.allowed_mime_types).toContain("video/quicktime");
            for (const mime of mimes) expect(rows[0]?.allowed_mime_types).toContain(mime);
            expect(new Set(rows[0]?.allowed_mime_types).size).toBe(rows[0]?.allowed_mime_types?.length);
          }
          throw new Error("__document_storage_rollback__");
        }),
      ).rejects.toThrow("__document_storage_rollback__");
    },
  );

  it.each(["anon", "authenticated"])("keeps document objects hidden from direct %s reads", async (role) => {
    await expect(
      dbAdmin.transaction(async (tx) => {
        const id = randomUUID();
        await tx.execute(sql`INSERT INTO storage.objects (id, bucket_id, name)
          VALUES (${id}, 'documents', ${`${randomUUID()}/documents/fixture.pdf`})`);
        await tx.execute(sql.raw(`SET LOCAL ROLE ${role}`));
        const rows = await tx.execute(sql`SELECT id FROM storage.objects WHERE id = ${id}`);
        expect(rows).toHaveLength(0);
        throw new Error("__document_storage_rollback__");
      }),
    ).rejects.toThrow("__document_storage_rollback__");
  });
});
