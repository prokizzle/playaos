import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ sign: vi.fn(), save: vi.fn(), upload: vi.fn() }));
vi.mock("./actions", () => ({ uploadPhoto: mocks.upload }));
vi.mock("./original-photo-actions", () => ({ createOriginalPhotoUpload: mocks.sign, saveOriginalPhoto: mocks.save }));

import { PhotoUpload } from "./photo-upload";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sign.mockResolvedValue({
    success: true,
    data: { uploadUrl: "https://storage.test/upload", key: "member/original.jpg" },
  });
  mocks.save.mockResolvedValue({ success: true, data: { originalUrl: "https://storage.test/photo" } });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
});
afterEach(() => vi.unstubAllGlobals());

describe("original photo upload", () => {
  it("uploads a full-size image directly to storage and commits the signed member key", async () => {
    render(<PhotoUpload currentPhotoUrl="/avatar.jpg" name="Ada" />);
    const file = new File([new ArrayBuffer(6 * 1024 * 1024)], "original.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Original photo"), { target: { files: [file] } });
    expect(await screen.findByRole("status")).toHaveTextContent("Original photo saved");
    expect(mocks.sign).toHaveBeenCalledWith("image/jpeg");
    expect(fetch).toHaveBeenCalledWith("https://storage.test/upload", {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: file,
    });
    expect(mocks.save).toHaveBeenCalledWith("member/original.jpg");
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(screen.getByRole("img")).toHaveAttribute("src", expect.stringContaining("avatar.jpg"));
  });
  it("rejects originals over 15 MB before signing or sending", async () => {
    render(<PhotoUpload currentPhotoUrl="/avatar.jpg" name="Ada" />);
    fireEvent.change(screen.getByLabelText("Original photo"), {
      target: { files: [new File([new ArrayBuffer(16 * 1024 * 1024)], "original.jpg", { type: "image/jpeg" })] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("up to 15 MB");
    expect(mocks.sign).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not mark a failed storage upload as saved and permits retry", async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false } as Response);
    render(<PhotoUpload currentPhotoUrl="/avatar.jpg" name="Ada" />);
    fireEvent.change(screen.getByLabelText("Original photo"), {
      target: { files: [new File(["photo"], "original.jpg", { type: "image/jpeg" })] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Failed to upload original photo");
    expect(mocks.save).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Upload Original Photo" })).not.toBeDisabled());
  });
});
