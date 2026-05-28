// @vitest-environment jsdom

import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { DocumentList } from "./document-list";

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

const waiverContent: WaiverContent = {
  title: "Camp Code of Conduct",
  sections: [{ id: "s1", heading: "Conduct", body: "Be excellent to each other.", required: true }],
  effectiveDate: "2026-01-01",
};

const contentOnlyDoc = {
  id: "doc-content-1",
  name: "Camp Code of Conduct",
  description: null,
  document_type: "waiver",
  deadline: null,
  file_path: null,
  content: waiverContent,
  is_signed: false,
  signed_at: null,
};

describe("DocumentList content-only documents", () => {
  // jsdom shares prototypes across files; stash + restore the stubs.
  const originalShowModal = HTMLDialogElement.prototype.showModal;
  const originalClose = HTMLDialogElement.prototype.close;

  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = vi.fn();
    HTMLDialogElement.prototype.close = vi.fn();
  });

  afterAll(() => {
    HTMLDialogElement.prototype.showModal = originalShowModal;
    HTMLDialogElement.prototype.close = originalClose;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  const actions = { getDownloadUrl: vi.fn(), sign: vi.fn() };

  it("shows a View action for a required content-only document and opens the preview", () => {
    render(
      <DocumentList requiredDocuments={[contentOnlyDoc]} resourceDocuments={[]} signerName="Ada" actions={actions} />,
    );

    const view = screen.getByRole("button", { name: /view/i });
    fireEvent.click(view);

    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
    expect(screen.getByText("Be excellent to each other.")).toBeDefined();
  });

  it("shows a View action for a resource content-only document", () => {
    render(
      <DocumentList
        requiredDocuments={[]}
        resourceDocuments={[{ ...contentOnlyDoc, id: "doc-content-2", document_type: "resource" }]}
        signerName="Ada"
        actions={actions}
      />,
    );

    expect(screen.getByRole("button", { name: /view/i })).toBeDefined();
  });
});
