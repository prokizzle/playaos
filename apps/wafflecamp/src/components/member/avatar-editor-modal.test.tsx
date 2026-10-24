import { forwardRef, useEffect } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Mock canvas returned by getImageScaledToCanvas — shared so toBlob spies apply to it
const mockCanvas = document.createElement("canvas");

function isMutableRef(ref: unknown): ref is { current: unknown } {
  return !!ref && typeof ref === "object" && "current" in ref;
}

vi.mock("react-avatar-editor", () => ({
  default: forwardRef((_props: { onImageReady?: (event: Event) => void }, ref) => {
    useEffect(() => _props.onImageReady?.(new Event("load")), [_props.onImageReady]);
    if (isMutableRef(ref)) {
      ref.current = {
        getImageScaledToCanvas: () => mockCanvas,
      };
    }
    return <canvas data-testid="avatar-editor" />;
  }),
}));

import { AvatarEditorModal } from "./avatar-editor-modal";

const defaultActions = {
  uploadPhoto: vi.fn().mockResolvedValue({ success: true, data: { url: "https://example.com/photo.jpg" } }),
};

describe("AvatarEditorModal", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders nothing when not open", () => {
    const { container } = render(
      <AvatarEditorModal open={false} onClose={vi.fn()} onSave={vi.fn()} actions={defaultActions} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing when open but no image provided", () => {
    const { container } = render(
      <AvatarEditorModal open={true} onClose={vi.fn()} onSave={vi.fn()} actions={{ uploadPhoto: vi.fn() }} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders editor when open with a file", () => {
    const file = new File(["img"], "test.jpg", { type: "image/jpeg" });
    render(
      <AvatarEditorModal open={true} onClose={vi.fn()} onSave={vi.fn()} initialImage={file} actions={defaultActions} />,
    );
    expect(screen.getByTestId("avatar-editor")).toBeTruthy();
  });

  it("renders editor when open with an existing URL", () => {
    render(
      <AvatarEditorModal
        open={true}
        onClose={vi.fn()}
        onSave={vi.fn()}
        initialImage="https://example.com/existing.jpg"
        actions={defaultActions}
      />,
    );
    expect(screen.getByTestId("avatar-editor")).toBeTruthy();
  });

  it("shows Save and Cancel buttons when open", () => {
    const file = new File(["img"], "test.jpg", { type: "image/jpeg" });
    render(
      <AvatarEditorModal open={true} onClose={vi.fn()} onSave={vi.fn()} initialImage={file} actions={defaultActions} />,
    );
    expect(screen.getByRole("button", { name: /save/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /cancel/i })).toBeTruthy();
  });

  it("calls onSave and onClose on successful upload", async () => {
    // Mock toBlob to call the callback synchronously with a fake blob
    const mockBlob = new Blob(["fake"], { type: "image/jpeg" });
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      callback(mockBlob);
    });

    const onSave = vi.fn();
    const onClose = vi.fn();
    const uploadPhoto = vi.fn().mockResolvedValue({ success: true, data: { url: "https://example.com/photo.jpg" } });

    const file = new File(["img"], "test.jpg", { type: "image/jpeg" });
    render(
      <AvatarEditorModal open={true} onClose={onClose} onSave={onSave} initialImage={file} actions={{ uploadPhoto }} />,
    );

    const saveBtn = screen.getByRole("button", { name: /save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(uploadPhoto).toHaveBeenCalledOnce();
      expect(onSave).toHaveBeenCalledWith("https://example.com/photo.jpg");
      expect(onClose).toHaveBeenCalledOnce();
    });

    const formData = uploadPhoto.mock.calls[0][0] as FormData;
    expect(formData.get("photo")).toBeInstanceOf(Blob);
    const originalField = formData.get("originalPhoto");
    expect(originalField).toBeInstanceOf(File);
    expect((originalField as File).name).toBe("test.jpg");
  });

  it("omits originalPhoto when re-cropping an existing avatar (initialImage is a URL string)", async () => {
    const mockBlob = new Blob(["fake"], { type: "image/jpeg" });
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      callback(mockBlob);
    });

    const uploadPhoto = vi.fn().mockResolvedValue({ success: true, data: { url: "https://example.com/photo.jpg" } });

    render(
      <AvatarEditorModal
        open={true}
        onClose={vi.fn()}
        onSave={vi.fn()}
        initialImage="https://example.com/previous-avatar.jpg"
        actions={{ uploadPhoto }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(uploadPhoto).toHaveBeenCalledOnce();
    });

    const formData = uploadPhoto.mock.calls[0][0] as FormData;
    expect(formData.get("photo")).toBeInstanceOf(Blob);
    expect(formData.get("originalPhoto")).toBeNull();
  });

  it("shows error and re-enables Save on upload failure", async () => {
    const mockBlob = new Blob(["fake"], { type: "image/jpeg" });
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      callback(mockBlob);
    });

    const uploadPhoto = vi.fn().mockResolvedValue({ success: false, error: "Upload failed", code: "UNKNOWN" });

    const file = new File(["img"], "test.jpg", { type: "image/jpeg" });
    render(
      <AvatarEditorModal
        open={true}
        onClose={vi.fn()}
        onSave={vi.fn()}
        initialImage={file}
        actions={{ uploadPhoto }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(screen.getByText("Upload failed")).toBeTruthy();
    });
    expect((screen.getByRole("button", { name: /save/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows error and re-enables Save when canvas produces a null blob", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      callback(null);
    });

    const file = new File(["img"], "test.jpg", { type: "image/jpeg" });
    render(
      <AvatarEditorModal open={true} onClose={vi.fn()} onSave={vi.fn()} initialImage={file} actions={defaultActions} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(screen.getByText("Failed to process image. Please try again.")).toBeTruthy();
    });
    expect((screen.getByRole("button", { name: /save/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows error and re-enables Save when uploadPhoto throws", async () => {
    const mockBlob = new Blob(["fake"], { type: "image/jpeg" });
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      callback(mockBlob);
    });

    const uploadPhoto = vi.fn().mockRejectedValue(new Error("Network error"));

    const file = new File(["img"], "test.jpg", { type: "image/jpeg" });
    render(
      <AvatarEditorModal
        open={true}
        onClose={vi.fn()}
        onSave={vi.fn()}
        initialImage={file}
        actions={{ uploadPhoto }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(screen.getByText("Upload failed. Please try again.")).toBeTruthy();
    });
    expect((screen.getByRole("button", { name: /save/i }) as HTMLButtonElement).disabled).toBe(false);
  });
});
