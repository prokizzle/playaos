import { describe, expect, it, vi } from "vitest";

import { buildStorageManifest, copyStorageManifest, type StorageCopyPorts } from "./migration-storage-manifest";

const ref = {
  sourceTable: "profiles",
  sourceId: "member",
  column: "profile_photo_path",
  sourceBucket: "photos",
  sourcePath: "member.jpg",
  previousValue: "member.jpg",
};
function fixture() {
  const manifest = buildStorageManifest("org", [ref], new Map([["profiles", new Map([["member", "profile"]])]]));
  let destination: Uint8Array | null = null;
  const ports: StorageCopyPorts = {
    downloadSource: vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3])),
    downloadDestination: vi.fn().mockImplementation(async () => destination),
    upload: vi.fn().mockImplementation(async (_entry, bytes) => {
      destination = bytes;
    }),
    rewrite: vi.fn().mockResolvedValue(undefined),
    save: vi.fn().mockResolvedValue(undefined),
  };
  return {
    manifest,
    ports,
    corrupt: () => {
      destination = new Uint8Array([8]);
    },
  };
}
describe("resumable storage copy", () => {
  it("downloads and verifies actual bytes before rewriting, preserves source, resumes without upload", async () => {
    const f = fixture();
    await copyStorageManifest(f.manifest, f.ports);
    expect(f.manifest.entries[0]).toMatchObject({ status: "rewritten", bytes: 3 });
    expect(f.manifest.entries[0].checksum).toHaveLength(64);
    expect(f.ports.rewrite).toHaveBeenCalledOnce();
    await copyStorageManifest(f.manifest, f.ports);
    expect(f.ports.upload).toHaveBeenCalledOnce();
    expect(f.ports.save).toHaveBeenCalled();
  });
  it("does not rewrite a failed source or a mismatched destination and records resumable error", async () => {
    const f = fixture();
    vi.mocked(f.ports.downloadSource).mockRejectedValueOnce(new Error("source unavailable"));
    await copyStorageManifest(f.manifest, f.ports);
    expect(f.manifest.entries[0].status).toBe("error");
    expect(f.ports.rewrite).not.toHaveBeenCalled();
    await copyStorageManifest(f.manifest, f.ports);
    f.corrupt();
    await copyStorageManifest(f.manifest, f.ports);
    expect(f.manifest.entries[0].error).toContain("checksum");
  });
  it("rejects retired listings, unsupported fields, traversal and missing durable row maps", () => {
    for (const input of [
      { ...ref, sourceBucket: "listing-images" },
      { ...ref, column: "email" },
      { ...ref, sourcePath: "../secret" },
    ])
      expect(() =>
        buildStorageManifest("org", [input], new Map([["profiles", new Map([["member", "profile"]])]])),
      ).toThrow();
    expect(() => buildStorageManifest("org", [ref], new Map())).toThrow(/map/);
  });
  it("resumes after a field rewrite failure with the same verified object", async () => {
    const f = fixture();
    vi.mocked(f.ports.rewrite).mockRejectedValueOnce(new Error("field was edited"));
    await copyStorageManifest(f.manifest, f.ports);
    expect(f.manifest.entries[0].status).toBe("error");
    await copyStorageManifest(f.manifest, f.ports);
    expect(f.manifest.entries[0].status).toBe("rewritten");
    expect(f.ports.upload).toHaveBeenCalledOnce();
  });
  it("rejects destination tampering before source or target operations", async () => {
    const f = fixture();
    f.manifest.entries[0].destinationPath = "someone-else/photo.jpg";
    await expect(copyStorageManifest(f.manifest, f.ports)).rejects.toThrow(/altered/);
    expect(f.ports.downloadSource).not.toHaveBeenCalled();
  });
});
