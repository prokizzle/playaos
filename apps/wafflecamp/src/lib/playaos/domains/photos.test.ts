import type { PlayaOSClient } from "@playaos/api-client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildPhotosDomain } from "./photos";

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

function photoForm(original = false) {
  const form = new FormData();
  form.set("photo", new File(["photo"], "photo.png", { type: "image/png" }));
  if (original) form.set("originalPhoto", new File(["original"], "original.jpg", { type: "image/jpeg" }));
  return form;
}

describe("photos — PlayaOS", () => {
  it("uploads bytes directly to signed storage and commits without replacing absent original", async () => {
    const createPhotoUploadUrl = vi
      .fn()
      .mockResolvedValue({ uploadUrl: "https://storage.example/upload", key: "avatar-key" });
    const setPhoto = vi.fn().mockResolvedValue({ avatarUrl: "https://storage.example/avatar" });
    const fetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetch);
    const domain = buildPhotosDomain(
      () => ({ members: { createPhotoUploadUrl, setPhoto } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(domain.upload(photoForm(), "member-1")).resolves.toEqual({
      url: expect.stringMatching(/^https:\/\/storage.example\/avatar\?t=\d+$/),
    });
    expect(createPhotoUploadUrl).toHaveBeenCalledWith({ contentType: "image/png", kind: "avatar" });
    expect(fetch).toHaveBeenCalledWith(
      "https://storage.example/upload",
      expect.objectContaining({ method: "PUT", body: expect.any(File) }),
    );
    expect(setPhoto).toHaveBeenCalledWith({ key: "avatar-key" });
  });

  it("clears stale original when best-effort original upload fails, retaining avatar", async () => {
    const adminPhotoUploadUrl = vi
      .fn()
      .mockResolvedValue({ uploadUrl: "https://storage.example/upload", key: "avatar-key" });
    const adminSetPhoto = vi.fn().mockResolvedValue({ avatarUrl: "https://storage.example/avatar" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false }));
    const domain = buildPhotosDomain(
      () => ({ members: { adminPhotoUploadUrl, adminSetPhoto } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await domain.upload(photoForm(true), "member-1", true);
    expect(adminSetPhoto).toHaveBeenCalledWith("member-1", { key: "avatar-key", originalKey: null });
    expect(adminPhotoUploadUrl).toHaveBeenLastCalledWith("member-1", { contentType: "image/jpeg", kind: "original" });
  });

  it("rejects unsupported originals before uploading avatar", async () => {
    const getClient = vi.fn();
    const form = photoForm();
    form.set("originalPhoto", new File(["bad"], "bad.gif", { type: "image/gif" }));
    await expect(buildPhotosDomain(getClient, "playaos").upload(form, "member-1")).rejects.toThrow(
      "Original must be a JPEG, PNG, or WebP image",
    );
    expect(getClient).not.toHaveBeenCalled();
  });
  it("falls back to cropped photo when original storage is missing", async () => {
    const adminPhotoDownloadUrl = vi
      .fn()
      .mockResolvedValueOnce({ url: "https://storage/original", fileName: "original.jpg" })
      .mockResolvedValueOnce({ url: "https://storage/avatar", fileName: "avatar.jpg" });
    const photo = new Blob(["avatar"]);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({ ok: false })
        .mockResolvedValueOnce({ ok: true, blob: async () => photo }),
    );
    const domain = buildPhotosDomain(
      () => ({ members: { adminPhotoDownloadUrl } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(domain.download("member", "actor")).resolves.toEqual({ photo, fileName: "avatar.jpg" });
    expect(adminPhotoDownloadUrl).toHaveBeenLastCalledWith("member", { original: false });
  });

  it("mobile upload returns bare URLs and delete relies on token-bound member", async () => {
    const createPhotoUploadUrl = vi.fn().mockResolvedValue({ uploadUrl: "https://storage/upload", key: "avatar" });
    const setPhoto = vi
      .fn()
      .mockResolvedValue({ avatarUrl: "https://storage/avatar", originalUrl: "https://storage/previous-original" });
    const deletePhoto = vi.fn().mockResolvedValue({ success: true });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    const domain = buildPhotosDomain(
      () => ({ members: { createPhotoUploadUrl, setPhoto, deletePhoto } }) as unknown as PlayaOSClient,
      "playaos",
    );
    const file = new File(["photo"], "photo.png", { type: "image/png" });
    await expect(domain.uploadMobile(file, null, "legacy-auth-id")).resolves.toEqual({
      avatarUrl: "https://storage/avatar",
      originalUrl: null,
    });
    await domain.delete("legacy-auth-id");
    expect(deletePhoto).toHaveBeenCalledWith();
  });
});

describe("actor-bound original retrieval", () => {
  it("calls only the token-bound member-self original contract without a selected member", async () => {
    const selfPhotoDownloadUrl = vi
      .fn()
      .mockResolvedValue({ url: "https://storage/original", fileName: "original.png" });
    const adminPhotoDownloadUrl = vi.fn();
    const domain = buildPhotosDomain(
      () => ({ members: { selfPhotoDownloadUrl, adminPhotoDownloadUrl } }) as unknown as PlayaOSClient,
      "playaos",
    );
    expect(await domain.selfOriginal()).toEqual({ url: "https://storage/original", fileName: "original.png" });
    expect(selfPhotoDownloadUrl).toHaveBeenCalledWith();
    expect(adminPhotoDownloadUrl).not.toHaveBeenCalled();
  });
  it("keeps missing original explicit and never falls back to the avatar or legacy backend", async () => {
    const { ApiClientError } = await import("@playaos/api-client");
    const selfPhotoDownloadUrl = vi.fn().mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Missing"));
    const adminPhotoDownloadUrl = vi.fn();
    const domain = buildPhotosDomain(
      () => ({ members: { selfPhotoDownloadUrl, adminPhotoDownloadUrl } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(domain.selfOriginal()).rejects.toThrow("No original photo is available");
    expect(adminPhotoDownloadUrl).not.toHaveBeenCalled();
    const getClient = vi.fn();
    await expect(buildPhotosDomain(getClient, "legacy").selfOriginal()).rejects.toThrow("unavailable");
    expect(getClient).not.toHaveBeenCalled();
  });
  it("preserves authorization and unavailable errors rather than claiming an absent original", async () => {
    for (const error of [new Error("Forbidden"), new Error("Storage unavailable")]) {
      const domain = buildPhotosDomain(
        () => ({ members: { selfPhotoDownloadUrl: vi.fn().mockRejectedValue(error) } }) as unknown as PlayaOSClient,
        "playaos",
      );
      await expect(domain.selfOriginal()).rejects.toBe(error);
    }
  });
});
