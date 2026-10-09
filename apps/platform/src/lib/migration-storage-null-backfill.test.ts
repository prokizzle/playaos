// @vitest-environment node

import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const mocks = vi.hoisted(() => ({
  where: vi.fn(),
  returning: vi.fn(),
  upload: vi.fn(),
  targetDownload: vi.fn(),
}));
vi.mock("@playa-os/db", async () => {
  const tables = await import("@playa-os/db/schema");
  return {
    profiles: tables.profiles,
    documents: tables.documents,
    documentSignatures: tables.documentSignatures,
    dbAdmin: {
      transaction: async (callback: (tx: object) => unknown) => callback({}),
      update: () => ({
        set: () => ({ where: mocks.where }),
      }),
    },
  };
});
vi.mock("./migration-id-map", () => ({ loadLookup: async () => new Map([["member", "profile"]]) }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    storage: { from: () => ({ download: async () => ({ data: new Blob(["photo"]), error: null }) }) },
  }),
}));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: () => ({
    storage: { from: () => ({ download: mocks.targetDownload, upload: mocks.upload }) },
  }),
}));

import { runStorageCopy } from "./migration-storage-adapter";

const session = { orgId: "org", projectUrl: "https://source.supabase.co", serviceRoleKey: "source-key" };
const reference = {
  sourceTable: "profiles",
  sourceId: "member",
  column: "profile_photo_original_path",
  sourceBucket: "photos",
  sourcePath: "original.jpg",
  previousValue: null,
};

afterEach(() => vi.resetAllMocks());

describe("missing imported original photo", () => {
  it("retains a verified object without claiming a rewrite when the original field changed", async () => {
    mocks.where.mockReturnValue({ returning: mocks.returning });
    mocks.returning.mockResolvedValue([]);
    mocks.targetDownload.mockResolvedValue({ data: new Blob(["photo"]), error: null });
    const directory = await mkdtemp(join(tmpdir(), "cutover-edited-original-"));
    try {
      const result = await runStorageCopy(session, [reference], join(directory, "manifest.json"));
      expect(result.entries[0]).toMatchObject({ previousValue: null, status: "error", bytes: 5 });
      expect(result.entries[0].error).toContain("field changed");
      expect(mocks.upload).not.toHaveBeenCalled();
      expect(result.entries[0].checksum).toHaveLength(64);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("uses a scoped SQL IS NULL compare-and-set after verified copying", async () => {
    mocks.where.mockReturnValue({ returning: mocks.returning });
    mocks.returning.mockResolvedValue([{ id: "profile" }]);
    mocks.targetDownload
      .mockResolvedValueOnce({ data: null, error: { statusCode: "404", message: "Object not found" } })
      .mockResolvedValue({ data: new Blob(["photo"]), error: null });
    mocks.upload.mockResolvedValue({ error: null });
    const directory = await mkdtemp(join(tmpdir(), "cutover-null-original-"));
    try {
      const result = await runStorageCopy(session, [reference], join(directory, "manifest.json"));
      expect(result.entries[0]).toMatchObject({ previousValue: null, status: "rewritten", bytes: 5 });
      const query = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0]);
      expect(query.sql).toContain('"profiles"."profile_photo_original_path" is null');
      expect(query.params).toContain("profile");
      expect(query.params).toContain("org");
      expect(query.params).not.toContain(null);
      expect(mocks.upload).toHaveBeenCalledWith(expect.any(String), expect.any(Uint8Array), {
        upsert: false,
        contentType: "image/jpeg",
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
