import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({
  createSignedUploadUrl: vi.fn(),
  deleteFile: vi.fn(),
  extractStorageKey: vi.fn(),
  getPublicUrl: vi.fn(),
  getSignedDownloadUrl: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/storage/client", () => storage);
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import {
  createProfilePhotoUploadUrl,
  deleteProfilePhoto,
  getProfilePhotoDownloadUrl,
  setProfilePhoto,
} from "./profile-photo";

const PROFILE_ID = "550e8400-e29b-41d4-a716-446655440000";

function mockDb({
  current = { profilePhotoPath: null },
  updated = [{ id: PROFILE_ID }],
  onSet,
}: {
  current?: { profilePhotoPath: string | null; profilePhotoOriginalPath?: string | null };
  updated?: Array<{ id: string }>;
  onSet?: (values: unknown) => void;
} = {}) {
  const tx = {
    select: () => ({
      from: () => ({ where: () => ({ for: () => ({ limit: () => Promise.resolve([current]) }) }) }),
    }),
    update: () => ({
      set: (values: unknown) => {
        onSet?.(values);
        return { where: () => ({ returning: () => Promise.resolve(updated) }) };
      },
    }),
  };
  return { transaction: (cb: (t: typeof tx) => unknown) => cb(tx) } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  storage.getSignedDownloadUrl.mockResolvedValue("https://signed-photo");
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-type": "image/jpeg", "content-length": "1024" }),
    }),
  );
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

  it("cleans up a legacy profile-ID filename photo from the portal", async () => {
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

afterEach(() => {
  vi.unstubAllGlobals();
});
it("rejects a foreign original key", async () => {
  const result = await setProfilePhoto({
    db: mockDb(),
    orgId: "org",
    profileId: PROFILE_ID,
    key: `${PROFILE_ID}/new.jpg`,
    originalKey: "someone-else/original.jpg",
  });
  expect(result).toMatchObject({ ok: false, code: "validation" });
  expect(fetch).not.toHaveBeenCalled();
});
it("preserves an existing original when omitted", async () => {
  const result = await setProfilePhoto({
    db: mockDb({ current: { profilePhotoPath: null, profilePhotoOriginalPath: "https://old-original" } }),
    orgId: "org",
    profileId: PROFILE_ID,
    key: `${PROFILE_ID}/new.jpg`,
  });
  expect(result).toMatchObject({ ok: true, value: { originalUrl: "https://old-original" } });
});
it("clears stale original when an attempted original upload failed", async () => {
  storage.extractStorageKey.mockReturnValue(`${PROFILE_ID}/original-old.jpg`);
  const result = await setProfilePhoto({
    db: mockDb({ current: { profilePhotoPath: null, profilePhotoOriginalPath: "https://old-original" } }),
    orgId: "org",
    profileId: PROFILE_ID,
    key: `${PROFILE_ID}/new.jpg`,
    originalKey: null,
  });
  expect(result).toMatchObject({ ok: true, value: { originalUrl: null } });
  expect(storage.deleteFile).toHaveBeenCalledWith("photos", `${PROFILE_ID}/original-old.jpg`);
});
it("rejects an oversized cropped photo before committing pointers", async () => {
  vi.mocked(fetch).mockResolvedValue({
    ok: true,
    headers: new Headers({ "content-type": "image/jpeg", "content-length": String(6 * 1024 * 1024) }),
  } as Response);
  const result = await setProfilePhoto({
    db: mockDb(),
    orgId: "org",
    profileId: PROFILE_ID,
    key: `${PROFILE_ID}/new.jpg`,
  });
  expect(result).toMatchObject({ ok: false, code: "validation" });
});

it("updates only the original photo while preserving the locked avatar", async () => {
  const avatarUrl = "https://cdn/photos/current-avatar.jpg";
  const set = vi.fn();
  const result = await setProfilePhoto({
    db: mockDb({ current: { profilePhotoPath: avatarUrl }, onSet: set }),
    orgId: "org-1",
    profileId: PROFILE_ID,
    originalKey: `${PROFILE_ID}/original-new.jpg`,
  });
  expect(result).toEqual({ ok: true, value: { avatarUrl, originalUrl: "https://cdn/photos/x.jpg" } });
  expect(set).toHaveBeenCalledWith({ profilePhotoOriginalPath: "https://cdn/photos/x.jpg" });
  expect(storage.deleteFile).not.toHaveBeenCalled();
});

it("requires an avatar before an original-only upload can commit", async () => {
  const set = vi.fn();
  const result = await setProfilePhoto({
    db: mockDb({ onSet: set }),
    orgId: "org-1",
    profileId: PROFILE_ID,
    originalKey: `${PROFILE_ID}/original.jpg`,
  });
  expect(result).toMatchObject({ ok: false, code: "validation", error: "Upload a profile photo first" });
  expect(set).not.toHaveBeenCalled();
});

it.each(["avatar", "original"])(
  "preserves a shared storage key still referenced after replacing the %s",
  async (kind) => {
    const shared = `${PROFILE_ID}/shared.jpg`;
    storage.extractStorageKey.mockReturnValue(shared);
    const result = await setProfilePhoto({
      db: mockDb({
        current: {
          profilePhotoPath: "https://cdn/photos/shared.jpg",
          profilePhotoOriginalPath: "https://cdn/photos/shared.jpg",
        },
      }),
      orgId: "org-1",
      profileId: PROFILE_ID,
      ...(kind === "avatar"
        ? { key: `${PROFILE_ID}/new-avatar.jpg` }
        : { originalKey: `${PROFILE_ID}/new-original.jpg` }),
    });
    expect(result.ok).toBe(true);
    expect(storage.deleteFile).not.toHaveBeenCalled();
  },
);

describe("original photo download ownership and fallback", () => {
  const orgId = "11111111-1111-4111-8111-111111111111";
  function photoDb(
    profile: { profilePhotoPath?: string | null; profilePhotoOriginalPath?: string | null; name?: string } | null,
  ) {
    const findFirst = vi.fn().mockResolvedValue(profile);
    return { db: { query: { profiles: { findFirst } } } as never, findFirst };
  }
  beforeEach(() => storage.extractStorageKey.mockReturnValue(null));

  it("signs only the owned original for five minutes and scopes its profile lookup to org and actor", async () => {
    const { db, findFirst } = photoDb({
      profilePhotoPath: `${PROFILE_ID}/avatar.jpg`,
      profilePhotoOriginalPath: `${PROFILE_ID}/original.jpg`,
      name: "Jane / Doe!",
    });
    const result = await getProfilePhotoDownloadUrl({
      db,
      orgId,
      profileId: PROFILE_ID,
      original: true,
      fallbackToAvatar: false,
    });
    expect(result).toEqual({ ok: true, value: { url: "https://signed-photo", fileName: "Jane  Doe.jpg" } });
    expect(storage.getSignedDownloadUrl).toHaveBeenCalledWith("photos", `${PROFILE_ID}/original.jpg`, 300);
    const { PgDialect } = await import("drizzle-orm/pg-core");
    const query = new PgDialect().sqlToQuery(findFirst.mock.calls[0][0].where);
    expect(query.sql).toContain('"profiles"."id"');
    expect(query.sql).toContain('"profiles"."org_id"');
    expect(query.params).toEqual([PROFILE_ID, orgId]);
  });

  it.each([
    null,
    { profilePhotoPath: `${PROFILE_ID}/avatar.jpg` },
    { profilePhotoOriginalPath: "other-member/original.jpg" },
    { profilePhotoOriginalPath: "https://foreign.example/photo.jpg" },
    { profilePhotoOriginalPath: `${PROFILE_ID}/../other/photo.jpg` },
  ])("does not sign a missing or non-owned original: %j", async (profile) => {
    const { db } = photoDb(profile);
    const result = await getProfilePhotoDownloadUrl({
      db,
      orgId,
      profileId: PROFILE_ID,
      original: true,
      fallbackToAvatar: false,
    });
    expect(result).toMatchObject({ ok: false, code: "not_found" });
    expect(storage.getSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it("extracts an owned stored public URL then signs the configured storage bucket, not the stored URL", async () => {
    const { db } = photoDb({
      profilePhotoOriginalPath: `https://storage.example/storage/v1/object/public/photos/${PROFILE_ID}/original.png`,
    });
    storage.extractStorageKey.mockReturnValue(`${PROFILE_ID}/original.png`);
    await getProfilePhotoDownloadUrl({ db, orgId, profileId: PROFILE_ID, original: true, fallbackToAvatar: false });
    expect(storage.getSignedDownloadUrl).toHaveBeenCalledWith("photos", `${PROFILE_ID}/original.png`, 300);
  });

  it("preserves administrator avatar fallback and legacy owned photo keys", async () => {
    const { db } = photoDb({ profilePhotoPath: `${PROFILE_ID}.jpg` });
    expect(await getProfilePhotoDownloadUrl({ db, orgId, profileId: PROFILE_ID })).toMatchObject({ ok: true });
    expect(storage.getSignedDownloadUrl).toHaveBeenCalledWith("photos", `${PROFILE_ID}.jpg`, 300);
  });

  it("preserves upstream signing errors instead of claiming the original is absent", async () => {
    const { db } = photoDb({ profilePhotoOriginalPath: `${PROFILE_ID}/original.jpg` });
    storage.getSignedDownloadUrl.mockRejectedValueOnce(new Error("Storage unavailable"));
    await expect(
      getProfilePhotoDownloadUrl({ db, orgId, profileId: PROFILE_ID, fallbackToAvatar: false }),
    ).rejects.toThrow("Storage unavailable");
  });
});
