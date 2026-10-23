import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { DocumentPreviewBody } from "./document-preview-body";

const getDownloadUrl = async () => ({ success: true as const, data: { url: "https://example.com/document" } });
it("allows a host office renderer after resolving a signed file URL", async () => {
  render(
    <DocumentPreviewBody
      filePath="manual.docx"
      fileName="Camp manual"
      getDownloadUrl={getDownloadUrl}
      renderFilePreview={({ url, fileName }) => (
        <p>
          {fileName}: {url}
        </p>
      )}
    />,
  );
  expect(await screen.findByText("Camp manual: https://example.com/document")).toBeTruthy();
});
it("keeps video playback in the shared preview instead of the office renderer", async () => {
  const renderer = vi.fn();
  render(
    <DocumentPreviewBody
      filePath="briefing.mp4"
      fileName="Briefing"
      getDownloadUrl={getDownloadUrl}
      renderFilePreview={renderer}
    />,
  );
  expect(await screen.findByLabelText("Briefing")).toHaveAttribute("src", "https://example.com/document");
  expect(renderer).not.toHaveBeenCalled();
});
it("retains external embed handling without invoking the file renderer", async () => {
  const renderer = vi.fn();
  render(
    <DocumentPreviewBody
      externalUrl="https://youtu.be/briefing"
      fileName="Briefing"
      getDownloadUrl={getDownloadUrl}
      renderFilePreview={renderer}
    />,
  );
  expect(screen.getByTitle("Briefing")).toHaveAttribute("src", "https://www.youtube.com/embed/briefing");
  expect(screen.getByTitle("Briefing")).toHaveAttribute(
    "sandbox",
    "allow-scripts allow-same-origin allow-presentation",
  );
  expect(screen.getByTitle("Briefing")).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
  expect(renderer).not.toHaveBeenCalled();
});
