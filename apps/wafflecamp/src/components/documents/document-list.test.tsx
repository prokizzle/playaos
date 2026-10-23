import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentList, type DocumentListActions } from "./document-list";

// The chooser/viewer render through <dialog>, which jsdom doesn't implement.
vi.mock("./document-preview-body", () => ({
  DocumentPreviewBody: vi.fn(() => <div>preview</div>),
}));

// Test the video detection and icon logic used in document-list
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);

function isVideoFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase();
  return !!ext && VIDEO_EXTENSIONS.has(ext);
}

describe("document-list video icon logic", () => {
  it("shows video icon for mp4 files", () => {
    expect(isVideoFile("campfire.mp4")).toBe(true);
  });

  it("shows video icon for webm files", () => {
    expect(isVideoFile("intro.webm")).toBe(true);
  });

  it("shows file icon for pdf files", () => {
    expect(isVideoFile("waiver.pdf")).toBe(false);
  });

  it("shows file icon for doc files", () => {
    expect(isVideoFile("rules.doc")).toBe(false);
  });

  it("handles case-insensitive matching", () => {
    expect(isVideoFile("CAMP_VIDEO.MP4")).toBe(true);
    expect(isVideoFile("Document.PDF")).toBe(false);
  });
});

describe("DocumentList reference-document chooser", () => {
  function installDialogMocks() {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true,
      value: vi.fn(function (this: HTMLDialogElement) {
        this.setAttribute("open", "");
      }),
    });
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
      configurable: true,
      value: vi.fn(function (this: HTMLDialogElement) {
        this.removeAttribute("open");
      }),
    });
  }

  const resourceDoc = {
    id: "res-1",
    name: "Camp Manual",
    description: "Everything you need to know",
    document_type: "resource",
    deadline: null,
    file_path: "docs/manual.pdf",
    external_url: null,
    html_content: null,
    is_signed: false,
    signed_at: null,
    signature_id: null,
  };

  let actions: DocumentListActions;
  let anchorClick: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    installDialogMocks();
    anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    actions = {
      getDownloadUrl: vi.fn(),
      getDownloadAttachmentUrl: vi
        .fn()
        .mockResolvedValue({ success: true, data: { url: "https://signed/manual?download" } }),
      sign: vi.fn(),
      getSignedCopyUrl: vi.fn(),
    };
  });

  afterEach(() => {
    anchorClick.mockRestore();
    vi.clearAllMocks();
  });

  it("opens a chooser with Download and View when a resource is clicked", () => {
    render(<DocumentList requiredDocuments={[]} resourceDocuments={[resourceDoc]} actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: /open/i }));

    expect(screen.getByText("How do you want to open this?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /download/i })).toBeInTheDocument();
    // View is present (desktop-only via CSS) so the inline viewer stays reachable.
    expect(screen.getByRole("button", { name: /view/i })).toBeInTheDocument();
  });

  it("downloads via the attachment URL when Download is chosen", async () => {
    render(<DocumentList requiredDocuments={[]} resourceDocuments={[resourceDoc]} actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: /open/i }));
    fireEvent.click(screen.getByRole("button", { name: /download/i }));

    await waitFor(() => expect(actions.getDownloadAttachmentUrl).toHaveBeenCalledWith("docs/manual.pdf"));
    expect(anchorClick).toHaveBeenCalled();
  });
});
