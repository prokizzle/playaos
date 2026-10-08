import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelectWhere, mockListFiles, mockDeleteFile, mockLogWarning } = vi.hoisted(() => ({
  mockSelectWhere: vi.fn(),
  mockListFiles: vi.fn(),
  mockDeleteFile: vi.fn(),
  mockLogWarning: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: () => ({ from: () => ({ where: mockSelectWhere }) }) },
}));

vi.mock("@playa-os/db/schema", () => ({
  profiles: { profilePhotoPath: "profiles.profile_photo_path" },
}));

vi.mock("drizzle-orm", () => ({
  or: vi.fn((...args: unknown[]) => args),
  isNotNull: vi.fn((a: unknown) => ({ type: "isNotNull", a })),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logWarning: mockLogWarning }));

vi.mock("@playa-os/portal-infra/storage/client", () => ({
  listFiles: mockListFiles,
  deleteFile: mockDeleteFile,
  extractStorageKey: (url: string) => url.split("/photos/")[1] ?? null,
}));

import { runProfilePhotoSweep } from "./profile-photo-sweep";

const publicUrl = (key: string) => `https://proj.supabase.co/storage/v1/object/public/photos/${key}`;
const OLD = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
const RECENT = new Date().toISOString();

beforeEach(() => {
  vi.clearAllMocks();
  mockListFiles.mockResolvedValue([]);
  mockDeleteFile.mockResolvedValue(undefined);
});

describe("runProfilePhotoSweep", () => {
  it("deletes stale unreferenced objects and keeps referenced ones", async () => {
    mockSelectWhere.mockResolvedValue([{ path: publicUrl("profile-1/keep.jpg") }]);
    mockListFiles.mockImplementation((_bucket: string, prefix: string) => {
      if (prefix === "") {
        return Promise.resolve([
          { name: "profile-1", id: null, updatedAt: null },
          { name: "legacy-gone.png", id: "legacy", updatedAt: OLD },
        ]);
      }
      if (prefix === "profile-1") {
        return Promise.resolve([
          { name: "keep.jpg", id: "a", updatedAt: OLD },
          { name: "orphan.jpg", id: "b", updatedAt: OLD },
        ]);
      }
      return Promise.resolve([]);
    });

    const stats = await runProfilePhotoSweep();

    expect(stats).toMatchObject({ scanned: 3, deleted: 2, failed: 0, truncated: false });
    expect(mockDeleteFile).toHaveBeenCalledWith("photos", "profile-1/orphan.jpg");
    expect(mockDeleteFile).toHaveBeenCalledWith("photos", "legacy-gone.png");
    expect(mockDeleteFile).not.toHaveBeenCalledWith("photos", "profile-1/keep.jpg");
  });

  it("leaves a recently-written object alone (in-flight upload grace window)", async () => {
    mockSelectWhere.mockResolvedValue([]);
    mockListFiles.mockImplementation((_bucket: string, prefix: string) => {
      if (prefix === "") return Promise.resolve([{ name: "profile-2", id: null, updatedAt: null }]);
      if (prefix === "profile-2") return Promise.resolve([{ name: "fresh.jpg", id: "f", updatedAt: RECENT }]);
      return Promise.resolve([]);
    });

    const stats = await runProfilePhotoSweep();

    expect(stats.scanned).toBe(1);
    expect(stats.deleted).toBe(0);
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("skips non-image and deeper-than-one-folder keys", async () => {
    mockSelectWhere.mockResolvedValue([]);
    mockListFiles.mockImplementation((_bucket: string, prefix: string) => {
      if (prefix === "") return Promise.resolve([{ name: "profile-3", id: null, updatedAt: null }]);
      if (prefix === "profile-3") {
        return Promise.resolve([
          { name: "notes.txt", id: "t", updatedAt: OLD },
          { name: "nested/deep.jpg", id: "d", updatedAt: OLD },
        ]);
      }
      return Promise.resolve([]);
    });

    const stats = await runProfilePhotoSweep();

    expect(stats.scanned).toBe(2);
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("stops before deleting once the deadline has passed", async () => {
    mockSelectWhere.mockResolvedValue([]);
    mockListFiles.mockResolvedValue([{ name: "profile-4", id: null, updatedAt: null }]);

    const stats = await runProfilePhotoSweep({ deadlineAt: Date.now() - 1 });

    expect(stats).toMatchObject({ deleted: 0, deadlineHit: true, truncated: true });
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("counts a failed delete and continues", async () => {
    mockSelectWhere.mockResolvedValue([]);
    mockListFiles.mockImplementation((_bucket: string, prefix: string) => {
      if (prefix === "") return Promise.resolve([{ name: "profile-5", id: null, updatedAt: null }]);
      if (prefix === "profile-5") {
        return Promise.resolve([
          { name: "gone.jpg", id: "g", updatedAt: OLD },
          { name: "gone2.jpg", id: "h", updatedAt: OLD },
        ]);
      }
      return Promise.resolve([]);
    });
    mockDeleteFile.mockRejectedValueOnce(new Error("storage down")).mockResolvedValueOnce(undefined);

    const stats = await runProfilePhotoSweep();

    expect(stats).toMatchObject({ scanned: 2, deleted: 1, failed: 1 });
    expect(mockLogWarning).toHaveBeenCalledTimes(1);
  });
});
