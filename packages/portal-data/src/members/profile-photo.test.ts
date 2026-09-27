import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({
  createSignedUploadUrl: vi.fn(),
  deleteFile: vi.fn(),
  extractStorageKey: vi.fn(),
  getPublicUrl: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/storage/client", () => storage);
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { createProfilePhotoUploadUrl, deleteProfilePhoto, setProfilePhoto } from "./profile-photo";

const PROFILE_ID = "550e8400-e29b-41d4-a716-446655440000";

function mockDb({
  current = { profilePhotoPath: null },
  updated = [{ id: PROFILE_ID }],
}: {
  current?: { profilePhotoPath: string | null };
  updated?: Array<{ id: string }>;
} = {}) {
  const tx = {
    select: () => ({
      from: () => ({ where: () => ({ for: () => ({ limit: () => Promise.resolve([current]) }) }) }),
    }),
    update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve(updated) }) }) }),
  };
  return { transaction: (cb: (t: typeof tx) => unknown) => cb(tx) } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  storage.createSignedUploadUrl.mockResolvedValue({ signedUrl: "https://signed", path: "photos/x", token: "tok" });
  storage.getPublicUrl.mockReturnValue("https://cdn/photos/x.jpg");
  storage.extractStorageKey.mockReturnValue("old.jpg");
  storage.deleteFile.mockResolvedValue(undefined);
});

describe("createProfilePhotoUploadUrl", () => {
  it("returns a signed URL for an allowed type", async () => {
    const res = await createProfilePhotoUploadUrl({ profileId: PROFILE_ID, contentType: "image/jpeg" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.uploadUrl).toBe("https://signed");
      expect(res.value.key).toMatch(new RegExp(`^${PROFILE_ID}/[0-9a-f-]+\\.jpg$`));
    }
    expect(storage.createSignedUploadUrl).toHaveBeenCalledWith(
      "photos",
      expect.stringMatching(new RegExp(`^${PROFILE_ID}/[0-9a-f-]+\\.jpg$`)),
      { upsert: true },
    );
  });

  it("rejects a disallowed type", async () => {
    const res = await createProfilePhotoUploadUrl({ profileId: PROFILE_ID, contentType: "image/gif" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
});

describe("setProfilePhoto", () => {
  it("sets the public URL for the uploaded key", async () => {
    const res = await setProfilePhoto({
      db: mockDb(),
      orgId: "org-1",
      profileId: PROFILE_ID,
      key: `${PROFILE_ID}/new.jpg`,
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.avatarUrl).toBe("https://cdn/photos/x.jpg");
  });

  it("deletes the old object after pointing at the new one", async () => {
    const db = mockDb({ current: { profilePhotoPath: "https://cdn/photos/old.png" } });
    storage.extractStorageKey.mockReturnValue(`${PROFILE_ID}/old.png`);

    const res = await setProfilePhoto({ db, orgId: "org-1", profileId: PROFILE_ID, key: `${PROFILE_ID}/new.jpg` });

    expect(res.ok).toBe(true);
    expect(storage.deleteFile).toHaveBeenCalledWith("photos", `${PROFILE_ID}/old.png`);
  });

  it("does not delete the old object when the DB update fails", async () => {
    const db = mockDb({ current: { profilePhotoPath: "https://cdn/photos/old.png" }, updated: [] });
    storage.extractStorageKey.mockReturnValue(`${PROFILE_ID}/old.png`);

    const res = await setProfilePhoto({ db, orgId: "org-1", profileId: PROFILE_ID, key: `${PROFILE_ID}/new.jpg` });

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });

  it("never deletes a stored path the profile does not own", async () => {
    const db = mockDb({ current: { profilePhotoPath: "https://cdn/photos/victim.png" } });
    storage.extractStorageKey.mockReturnValue("victim.png");

    const res = await setProfilePhoto({ db, orgId: "org-1", profileId: PROFILE_ID, key: `${PROFILE_ID}/new.jpg` });

    expect(res.ok).toBe(true);
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });

  it("cleans up a legacy ${profileId}.{ext} photo from the portal", async () => {
    const db = mockDb({ current: { profilePhotoPath: "https://cdn/photos/legacy.png" } });
    storage.extractStorageKey.mockReturnValue(`${PROFILE_ID}.png`);

    const res = await setProfilePhoto({ db, orgId: "org-1", profileId: PROFILE_ID, key: `${PROFILE_ID}/new.jpg` });

    expect(res.ok).toBe(true);
    expect(storage.deleteFile).toHaveBeenCalledWith("photos", `${PROFILE_ID}.png`);
  });

  it("rejects a foreign key", async () => {
    const res = await setProfilePhoto({ db: mockDb(), orgId: "org-1", profileId: PROFILE_ID, key: "other.jpg" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
});

describe("deleteProfilePhoto", () => {
  it("clears the photo", async () => {
    const res = await deleteProfilePhoto({ db: mockDb(), orgId: "org-1", profileId: PROFILE_ID });
    expect(res).toEqual({ ok: true, value: { success: true } });
  });

  it("removes the stored file for an owned key after clearing the column", async () => {
    const db = mockDb({ current: { profilePhotoPath: "https://cdn/photos/x.png" } });
    storage.extractStorageKey.mockReturnValue(`${PROFILE_ID}/old.png`);
    const res = await deleteProfilePhoto({ db, orgId: "org-1", profileId: PROFILE_ID });
    expect(res.ok).toBe(true);
    expect(storage.deleteFile).toHaveBeenCalledWith("photos", `${PROFILE_ID}/old.png`);
  });

  it("does not remove the stored file when the DB update fails", async () => {
    const db = mockDb({ current: { profilePhotoPath: "https://cdn/photos/old.png" }, updated: [] });
    const res = await deleteProfilePhoto({ db, orgId: "org-1", profileId: PROFILE_ID });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });

  it("never deletes a stored path the profile does not own", async () => {
    const db = mockDb({ current: { profilePhotoPath: "https://cdn/photos/victim.png" } });
    storage.extractStorageKey.mockReturnValue("victim.png");
    const res = await deleteProfilePhoto({ db, orgId: "org-1", profileId: PROFILE_ID });
    expect(res.ok).toBe(true);
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });
});
