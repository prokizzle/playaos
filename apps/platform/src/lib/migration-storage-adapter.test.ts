// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("@playa-os/db", () => ({ dbAdmin: {}, documents: {}, documentSignatures: {}, profiles: {} }));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({ createServiceClient: vi.fn() }));
vi.mock("./migration-id-map", () => ({ loadLookup: vi.fn() }));

import { saveStorageManifest } from "./migration-storage-adapter";
import type { StorageManifest } from "./migration-storage-manifest";

describe("storage manifest checkpoint", () => {
  it("removes unpublished temporary bytes when atomic replacement fails", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cutover-manifest-"));
    const path = join(directory, "manifest.json");
    await mkdir(path);
    try {
      await expect(saveStorageManifest(path, { version: 1, orgId: "org", entries: [] })).rejects.toThrow();
      expect((await stat(path)).isDirectory()).toBe(true);
      await expect(stat(`${path}.tmp`)).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("persists private resumable state through atomic replacement without losing its identity", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cutover-manifest-"));
    const path = join(directory, "restricted", "manifest.json");
    const manifest: StorageManifest = { version: 1, orgId: "org", entries: [] };
    try {
      await saveStorageManifest(path, manifest);
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual(manifest);
      expect((await stat(path)).mode & 0o777).toBe(0o600);
      expect((await stat(join(directory, "restricted"))).mode & 0o777).toBe(0o700);
      await saveStorageManifest(path, manifest);
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual(manifest);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
