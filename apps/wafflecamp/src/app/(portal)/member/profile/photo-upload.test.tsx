import { render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { PhotoUpload } from "./photo-upload";

const shared = vi.hoisted(() => vi.fn());
vi.mock("@playaos/ui-kit", () => ({ MemberPhotoUpload: shared }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/member/avatar-cropper", () => ({
  avatarUploadActions: vi.fn(() => ({ uploadPhoto: vi.fn() })),
  renderWafflecampAvatarCropper: vi.fn(),
}));
beforeEach(() => shared.mockReset());
it("injects a fresh actor-bound original URL loader rather than converting it to a replacement file", async () => {
  const loadOriginalPhoto = vi
    .fn()
    .mockResolvedValue({ success: true, data: { url: "https://storage/original", fileName: "original.png" } });
  render(
    <PhotoUpload
      name="Member"
      subjectKey="member"
      currentPhotoUrl="/avatar.jpg"
      actions={{ uploadPhoto: vi.fn(), loadOriginalPhoto }}
    />,
  );
  const props = shared.mock.calls.at(-1)?.[0];
  expect(props.subjectKey).toBe("member");
  expect(await props.loadOriginalPhoto()).toBe("https://storage/original");
  expect(loadOriginalPhoto).toHaveBeenCalledWith();
});
it("turns serialized source failures into retryable client errors without selecting the avatar", async () => {
  const loadOriginalPhoto = vi
    .fn()
    .mockResolvedValue({ success: false, error: "No original photo is available", code: "NOT_FOUND" });
  render(
    <PhotoUpload name="Member" currentPhotoUrl="/avatar.jpg" actions={{ uploadPhoto: vi.fn(), loadOriginalPhoto }} />,
  );
  await expect(shared.mock.calls.at(-1)?.[0].loadOriginalPhoto()).rejects.toThrow("No original photo is available");
});
it("keeps loader-less administrator and legacy wrappers unchanged", () => {
  render(<PhotoUpload name="Other member" currentPhotoUrl="/other-avatar.jpg" actions={{ uploadPhoto: vi.fn() }} />);
  expect(shared.mock.calls.at(-1)?.[0].loadOriginalPhoto).toBeUndefined();
});

it("sanitizes an unexpected action rejection for the shared retry UI", async () => {
  const loadOriginalPhoto = vi.fn().mockRejectedValue(new Error("private upstream details"));
  render(
    <PhotoUpload name="Member" currentPhotoUrl="/avatar.jpg" actions={{ uploadPhoto: vi.fn(), loadOriginalPhoto }} />,
  );
  await expect(shared.mock.calls.at(-1)?.[0].loadOriginalPhoto()).rejects.toThrow(
    "Unable to load the original photo. Please try again.",
  );
});
