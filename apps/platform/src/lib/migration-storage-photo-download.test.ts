import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  createSignedUploadUrl: vi.fn(),
  deleteFile: vi.fn(),
  extractStorageKey: () => null,
  getPublicUrl: vi.fn(),
  getSignedDownloadUrl: vi.fn().mockResolvedValue("https://target.test/signed-photo"),
}));

import { getProfilePhotoDownloadUrl } from "../../../../packages/portal-data/src/members/profile-photo";
import { buildStorageManifest } from "./migration-storage-manifest";

describe("imported photo downloads", () => {
  it("accepts imported cropped and original object keys through the real profile ownership sentinel", async () => {
    const references = ["profile_photo_path", "profile_photo_original_path"].map((column) => ({
      sourceTable: "profiles",
      sourceId: "source",
      column,
      sourceBucket: "photos",
      sourcePath: `${column}.jpg`,
      previousValue: `${column}.jpg`,
    }));
    const manifest = buildStorageManifest(
      "org",
      references,
      new Map([["profiles", new Map([["source", "target-profile"]])]]),
    );
    const db = {
      query: {
        profiles: {
          findFirst: vi.fn().mockResolvedValue({
            profilePhotoPath: manifest.entries[0].destinationPath,
            profilePhotoOriginalPath: manifest.entries[1].destinationPath,
            name: "Member",
          }),
        },
      },
    } as unknown as Parameters<typeof getProfilePhotoDownloadUrl>[0]["db"];
    for (const original of [false, true])
      expect(
        await getProfilePhotoDownloadUrl({ db, orgId: "org", profileId: "target-profile", original }),
      ).toMatchObject({ ok: true });
  });
});
