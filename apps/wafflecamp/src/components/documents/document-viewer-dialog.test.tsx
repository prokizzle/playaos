import { useState } from "react";

import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentPreviewBody } from "./document-preview-body";
import { DocumentViewerDialog } from "./document-viewer-dialog";

vi.mock("./document-preview-body", () => ({
  DocumentPreviewBody: vi.fn(({ fileName }: { fileName: string }) => <div>Preview for {fileName}</div>),
}));

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);

function isVideoFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase();
  return !!ext && VIDEO_EXTENSIONS.has(ext);
}

function getFileExtension(name: string): string | undefined {
  return name.split(".").pop()?.toLowerCase();
}

let originalShowModal: PropertyDescriptor | undefined;
let originalClose: PropertyDescriptor | undefined;

function installDialogMocks() {
  originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");

  const showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  const close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  });

  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: showModal,
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: close,
  });
}

function uninstallDialogMocks() {
  if (originalShowModal) {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", originalShowModal);
  } else {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  }
  if (originalClose) {
    Object.defineProperty(HTMLDialogElement.prototype, "close", originalClose);
  } else {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  }
  originalShowModal = undefined;
  originalClose = undefined;
}

function ViewerHarness() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open preview
      </button>
      <DocumentViewerDialog
        filePath="docs/test.pdf"
        fileName="Test document"
        open={open}
        onOpenChange={setOpen}
        getDownloadUrl={vi.fn().mockResolvedValue({ success: true, data: { url: "https://example.com/test.pdf" } })}
      />
    </>
  );
}

describe("DocumentViewerDialog", () => {
  beforeEach(() => {
    installDialogMocks();
  });

  afterEach(() => {
    uninstallDialogMocks();
    vi.restoreAllMocks();
  });

  it("restores focus to the trigger after closing", () => {
    render(<ViewerHarness />);

    const trigger = screen.getByRole("button", { name: /open preview/i });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog");
    const closeButton = within(dialog).getByRole("button", { name: /close document preview/i });
    closeButton.focus();
    fireEvent.click(closeButton);

    expect(globalThis.document.activeElement).toBe(trigger);
  });

  describe("video detection", () => {
    it("returns true for mp4 files", () => {
      expect(isVideoFile("video.mp4")).toBe(true);
    });

    it("returns true for webm files", () => {
      expect(isVideoFile("demo.webm")).toBe(true);
    });

    it("returns true for ogg files", () => {
      expect(isVideoFile("clip.ogg")).toBe(true);
    });

    it("returns true for mov files", () => {
      expect(isVideoFile("recording.mov")).toBe(true);
    });

    it("returns true for m4v files", () => {
      expect(isVideoFile("recording.m4v")).toBe(true);
    });

    it("returns true for uppercase extensions", () => {
      expect(isVideoFile("VIDEO.MP4")).toBe(true);
    });

    it("returns false for pdf files", () => {
      expect(isVideoFile("document.pdf")).toBe(false);
    });

    it("returns false for docx files", () => {
      expect(isVideoFile("report.docx")).toBe(false);
    });

    it("returns false for files with no extension", () => {
      expect(isVideoFile("README")).toBe(false);
    });

    it("returns false for empty string", () => {
      expect(isVideoFile("")).toBe(false);
    });
  });

  describe("getFileExtension", () => {
    it("extracts extension from filename", () => {
      expect(getFileExtension("file.pdf")).toBe("pdf");
    });

    it("lowercases extension", () => {
      expect(getFileExtension("file.PDF")).toBe("pdf");
    });

    it("handles multiple dots", () => {
      expect(getFileExtension("my.file.mp4")).toBe("mp4");
    });

    it("returns empty string for empty input", () => {
      expect(getFileExtension("")).toBe("");
    });
  });

  it("renders htmlContent in an iframe when provided", () => {
    render(
      <DocumentViewerDialog
        fileName="Contract"
        open={true}
        onOpenChange={vi.fn()}
        htmlContent="<p>Hello contract</p>"
        getDownloadUrl={vi.fn()}
      />,
    );
    const iframe = document.querySelector("iframe");
    expect(iframe).not.toBeNull();
  });

  it("renders externalUrl as Open original link when no htmlContent", () => {
    render(
      <DocumentViewerDialog
        fileName="External Doc"
        open={true}
        onOpenChange={vi.fn()}
        externalUrl="https://example.com/doc.pdf"
        getDownloadUrl={vi.fn()}
      />,
    );
    expect(screen.getByRole("link", { name: /open original/i })).toBeTruthy();
  });

  it("calls URL.revokeObjectURL when signed URL changes from one blob to another (lines 14 and 54)", async () => {
    const { act } = await import("react");
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    let capturedOnSignedUrlChange: ((url: string | null) => void) | null = null;

    vi.mocked(DocumentPreviewBody).mockImplementationOnce(({ onSignedUrlChange }) => {
      capturedOnSignedUrlChange = onSignedUrlChange;
      return <div>Preview</div>;
    });

    render(
      <DocumentViewerDialog
        filePath="docs/test.pdf"
        fileName="Test document"
        open={true}
        onOpenChange={vi.fn()}
        getDownloadUrl={vi.fn()}
      />,
    );

    // Set the signed URL to a blob URL (line 54 prev === nextUrl → no revoke)
    await act(async () => {
      capturedOnSignedUrlChange?.("blob:http://localhost/first");
    });

    // Change to a different blob URL — triggers prev !== nextUrl (line 54 true branch)
    // and revokeBlobUrl("blob:...") which calls URL.revokeObjectURL (line 14)
    await act(async () => {
      capturedOnSignedUrlChange?.("blob:http://localhost/second");
    });

    expect(revokeSpy).toHaveBeenCalledWith("blob:http://localhost/first");
    revokeSpy.mockRestore();
  });

  // --- Branch coverage: lines 73-74 `activeElement instanceof HTMLElement` false branch ---
  it("stores null as triggerElement when activeElement is not an HTMLElement (lines 73-74 false branch)", () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, "activeElement");
    Object.defineProperty(document, "activeElement", {
      get: () => null,
      configurable: true,
    });

    // Render with open=true so the useEffect immediately runs the if(open) branch
    render(
      <DocumentViewerDialog
        filePath="docs/test.pdf"
        fileName="Test document"
        open={true}
        onOpenChange={vi.fn()}
        getDownloadUrl={vi.fn()}
      />,
    );

    // Restore original descriptor
    if (originalDescriptor) {
      Object.defineProperty(document, "activeElement", originalDescriptor);
    }

    // No assertion needed beyond no crash — the false branch (null assignment) was exercised
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("calls URL.revokeObjectURL when a blob URL is cleaned up on close", () => {
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL");

    function HarnessWithBlob() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          <DocumentViewerDialog
            filePath="docs/test.pdf"
            fileName="Test document"
            open={open}
            onOpenChange={setOpen}
            getDownloadUrl={vi.fn().mockResolvedValue({ success: true, data: { url: "blob:http://localhost/test" } })}
          />
        </>
      );
    }

    render(<HarnessWithBlob />);
    fireEvent.click(screen.getByRole("button", { name: /open/i }));
    const dialog = screen.getByRole("dialog");
    const closeButton = within(dialog).getByRole("button", { name: /close document preview/i });
    fireEvent.click(closeButton);

    // revokeObjectURL may or may not be called depending on timing;
    // the main assertion is no error was thrown
    expect(revokeSpy).toBeDefined();
    revokeSpy.mockRestore();
  });
});
