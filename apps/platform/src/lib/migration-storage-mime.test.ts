// @vitest-environment node

import { beforeEach, expect, it, vi } from "vitest";

import type { StorageCopyPorts, StorageManifest } from "./migration-storage-manifest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const mocks = vi.hoisted(() => ({ upload: vi.fn() }));
vi.mock("@playa-os/db", () => ({
  dbAdmin: { transaction: (run: (tx: object) => unknown) => run({}) },
  documents: {},
  documentSignatures: {},
  profiles: {},
}));
vi.mock("./migration-id-map", () => ({ loadLookup: () => new Map([["source", "target"]]) }));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: () => ({ storage: { from: () => ({ upload: mocks.upload }) } }),
}));
vi.mock("./migration-storage-manifest", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./migration-storage-manifest")>()),
  copyStorageManifest: async (manifest: StorageManifest, ports: StorageCopyPorts) => {
    for (const entry of manifest.entries) await ports.upload(entry, new Uint8Array([1]));
  },
}));

import { runStorageCopy } from "./migration-storage-adapter";

const TYPES: Array<[string, string]> = [
  ["pdf", "application/pdf"],
  ["doc", "application/msword"],
  ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ["mp4", "video/mp4"],
  ["webm", "video/webm"],
  ["ogv", "video/ogg"],
  ["ogg", "video/ogg"],
  ["mov", "video/quicktime"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"],
];
beforeEach(() => {
  mocks.upload.mockReset().mockResolvedValue({ error: null });
});
it.each(
  TYPES.flatMap(([extension, mime]) => [
    [extension, mime],
    [extension.toUpperCase(), mime],
  ]),
)("copies .%s with its supported MIME type %s", async (extension, mime) => {
  const directory = await mkdtemp(join(tmpdir(), "cutover-mime-"));
  try {
    const image = mime.startsWith("image/");
    await runStorageCopy(
      { orgId: "org", projectUrl: "https://source.supabase.co", serviceRoleKey: "test-key" },
      [
        {
          sourceTable: image ? "profiles" : "documents",
          sourceId: "source",
          column: image ? "profile_photo_path" : "file_path",
          sourceBucket: image ? "photos" : "documents",
          sourcePath: `fixture.${extension}`,
          previousValue: `fixture.${extension}`,
        },
      ],
      join(directory, "manifest.json"),
    );
    expect(mocks.upload).toHaveBeenCalledOnce();
    expect(mocks.upload.mock.calls[0]?.[2]).toEqual({ upsert: false, contentType: mime });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
