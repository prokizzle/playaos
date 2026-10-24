import { describe, expect, it, vi } from "vitest";

import { avatarUploadActions } from "./avatar-cropper";

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

function text(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Expected text file contents"));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

describe("Wafflecamp avatar Server Action transport", () => {
  it("rejects combined avatar and original bytes before invoking the Server Action", async () => {
    const uploadPhoto = vi.fn().mockResolvedValue({ success: true, data: { url: "/saved.jpg" } });
    // Each real file fits the independent API limit, but their combined upload does not.
    const avatar = new Blob([new Uint8Array(1024 * 1024)], { type: "image/jpeg" });
    const original = new File([new Uint8Array(3 * 1024 * 1024)], "portrait.png", { type: "image/png" });
    await expect(avatarUploadActions({ uploadPhoto }).uploadPhoto(avatar, original)).rejects.toThrow(
      "choose a smaller photo",
    );
    expect(uploadPhoto).not.toHaveBeenCalled();
  });

  it("preserves small cropped/original bytes and omits the original during a recrop", async () => {
    const uploadPhoto = vi.fn().mockResolvedValue({ success: true, data: { url: "/saved.jpg" } });
    const actions = avatarUploadActions({ uploadPhoto });
    const avatar = new Blob(["cropped pixels"], { type: "image/jpeg" });
    const original = new File(["original pixels"], "portrait.png", { type: "image/png" });
    await expect(actions.uploadPhoto(avatar, original)).resolves.toEqual({ url: "/saved.jpg" });
    const upload = uploadPhoto.mock.calls[0][0] as FormData;
    const uploadedAvatar = upload.get("photo");
    const uploadedOriginal = upload.get("originalPhoto");
    expect(uploadedAvatar).toBeInstanceOf(Blob);
    expect(uploadedOriginal).toBeInstanceOf(File);
    if (!(uploadedAvatar instanceof Blob) || !(uploadedOriginal instanceof File))
      throw new Error("Missing photo files");
    expect(await text(uploadedAvatar)).toBe("cropped pixels");
    expect(await text(uploadedOriginal)).toBe("original pixels");
    expect(uploadedOriginal.name).toBe("portrait.png");
    expect(uploadedOriginal.type).toBe("image/png");
    await actions.uploadPhoto(avatar);
    expect((uploadPhoto.mock.calls[1][0] as FormData).get("originalPhoto")).toBeNull();
  });
});
