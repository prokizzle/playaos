import type { MemberDocumentPage } from "@playaos/api-client";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type { SignDialogProps } from "./documents/sign-dialog";

vi.mock("./documents/sign-dialog", () => ({
  SignDialog: ({ document, actions, readOnly, onOpenChange }: SignDialogProps) => (
    <div>
      <p>
        {readOnly ? "Preview" : "Signing"}: {document.content.kind}
      </p>
      {actions && (
        <button type="button" onClick={() => void actions.sign(document.id, "signature", "Legal Name")}>
          Confirm signature
        </button>
      )}
      <button type="button" onClick={() => onOpenChange(false)}>
        Close dialog
      </button>
    </div>
  ),
}));

import { MemberDocumentHub, type MemberDocumentHubActions } from "./member-document-hub";

function page(): MemberDocumentPage {
  return {
    eventId: null,
    defaultLegalName: "Legal Name",
    documents: [
      {
        id: "agreement",
        name: "Camp agreement",
        description: "Read carefully",
        documentType: "required",
        deadline: "2027-08-01",
        filePath: null,
        externalUrl: null,
        htmlContent: "<p>Terms</p>",
        signatureId: null,
        isSigned: false,
        signedAt: null,
      },
      {
        id: "manual",
        name: "Camp manual",
        description: null,
        documentType: "resource",
        deadline: null,
        filePath: null,
        externalUrl: "https://example.com/manual",
        htmlContent: null,
        signatureId: null,
        isSigned: false,
        signedAt: null,
      },
    ],
    pastYearGroups: [
      {
        year: 2026,
        documents: [
          {
            id: "old",
            name: "Old manual",
            description: null,
            filePath: "old.pdf",
            externalUrl: null,
            htmlContent: null,
            eventId: null,
            eventName: null,
          },
        ],
      },
    ],
  };
}
function actions(): MemberDocumentHubActions {
  return {
    sign: vi.fn().mockResolvedValue({ success: true, data: { signatureId: "signed" } }),
    getDownloadUrl: vi.fn().mockResolvedValue({ success: true, data: { url: "https://example.com/file" } }),
    getDownloadAttachmentUrl: vi
      .fn()
      .mockResolvedValue({ success: true, data: { url: "https://example.com/download" } }),
    getSignedCopyUrl: vi.fn().mockResolvedValue({ success: true, data: { url: "https://example.com/signed" } }),
  };
}
it("preserves a successful signature and receipt when refresh fails, then retries only the read", async () => {
  const callbacks = actions();
  const loadPage = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({
      ...page(),
      documents: page().documents.map((document) => ({
        ...document,
        isSigned: true,
        signatureId: document.id === "agreement" ? "signed" : null,
      })),
    });
  render(<MemberDocumentHub page={page()} actions={callbacks} loadPage={loadPage} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign Now" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm signature" }));
  await screen.findByRole("button", { name: "Retry loading documents" });
  expect(screen.queryByRole("button", { name: "Sign Now" })).toBeNull();
  expect(screen.getByText("Signature saved; checking status")).toBeTruthy();
  expect(screen.queryByText("Signed", { exact: true })).toBeNull();
  expect(screen.getByRole("button", { name: "Download signed copy of Camp agreement" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading documents" }));
  await waitFor(() => expect(loadPage).toHaveBeenCalledTimes(2));
  expect(callbacks.sign).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Download signed copy of Camp agreement" }));
  expect(await screen.findByRole("link", { name: "Open signed copy of Camp agreement" })).toHaveAttribute(
    "href",
    "https://example.com/signed",
  );
});
it("uses the existing read-only HTML dialog and exposes past resources on demand", () => {
  render(<MemberDocumentHub page={page()} actions={actions()} loadPage={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "View" }));
  expect(screen.getByText("Preview: html")).toBeTruthy();
  expect(screen.queryByText("Old manual")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Past Years" }));
  expect(screen.getByText("Old manual")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Past Years" })).toHaveAttribute("aria-expanded", "true");
});
it("heads each event's past resources when a year has more than one source (playa-0i3qp.11.2.68)", () => {
  const resource = (id: string, eventName: string | null, eventId: string | null = eventName) => ({
    id,
    name: `Doc ${id}`,
    description: null,
    filePath: null,
    externalUrl: "https://example.com/doc",
    htmlContent: null,
    eventId,
    eventName,
  });
  const mixed: MemberDocumentPage = {
    ...page(),
    pastYearGroups: [
      { year: 2026, documents: [resource("a", null), resource("b", "Main burn"), resource("c", "Spring burn")] },
      { year: 2025, documents: [resource("d", "Regional")] },
    ],
  };
  render(<MemberDocumentHub page={mixed} actions={actions()} loadPage={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Past Years" }));
  for (const label of ["General", "Main burn", "Spring burn"]) {
    expect(screen.getByRole("heading", { level: 4, name: label })).toBeTruthy();
  }
  // A year with a single source needs no sub-heading.
  expect(screen.queryByRole("heading", { level: 4, name: "Regional" })).toBeNull();
  expect(screen.getByText("Doc d")).toBeTruthy();
});
it("keeps two same-named past events of a year apart, and opens a content-only past resource", () => {
  const twoBurns: MemberDocumentPage = {
    ...page(),
    pastYearGroups: [
      {
        year: 2026,
        documents: [
          {
            id: "a",
            name: "Doc a",
            description: null,
            filePath: null,
            externalUrl: null,
            htmlContent: "<p>Old terms</p>",
            eventId: "ev-1",
            eventName: "Burn",
          },
          {
            id: "b",
            name: "Doc b",
            description: null,
            filePath: "b.pdf",
            externalUrl: null,
            htmlContent: null,
            eventId: "ev-2",
            eventName: "Burn",
          },
        ],
      },
    ],
  };
  render(<MemberDocumentHub page={twoBurns} actions={actions()} loadPage={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Past Years" }));
  expect(screen.getAllByRole("heading", { level: 4, name: "Burn" })).toHaveLength(2);
  // The content-only resource gets an Open action instead of a dead card.
  const card = screen.getByRole("article", { name: "Doc a" });
  expect(within(card).getByRole("button", { name: "Open" })).toBeTruthy();
});
it("keeps failed signatures unsigned without refreshing", async () => {
  const callbacks = actions();
  callbacks.sign = vi.fn().mockResolvedValue({ success: false, error: "Rejected" });
  const loadPage = vi.fn();
  render(<MemberDocumentHub page={page()} actions={callbacks} loadPage={loadPage} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign Now" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm signature" }));
  await waitFor(() => expect(callbacks.sign).toHaveBeenCalledTimes(1));
  expect(loadPage).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Sign Now" })).toBeTruthy();
});

it("uses canonical unsigned status after a successful read while keeping the saved copy", async () => {
  const callbacks = actions();
  const onRefresh = vi.fn();
  const loadPage = vi.fn().mockResolvedValue(page());
  render(<MemberDocumentHub page={page()} actions={callbacks} loadPage={loadPage} onRefresh={onRefresh} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign Now" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm signature" }));
  await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("button", { name: "Sign Now" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Download signed copy of Camp agreement" })).toBeTruthy();
});

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
});
it("offers download and the shared external viewer from the resource chooser", () => {
  render(<MemberDocumentHub page={page()} actions={actions()} loadPage={vi.fn()} />);
  fireEvent.click(within(screen.getByRole("region", { name: "Resources" })).getByRole("button", { name: "Open" }));
  const chooser = screen.getByRole("dialog", { name: "Camp manual" });
  expect(within(chooser).getByRole("link", { name: "Open" })).toHaveAttribute("href", "https://example.com/manual");
  fireEvent.click(within(chooser).getByRole("button", { name: "View" }));
  expect(screen.getByText("Preview: external")).toBeTruthy();
});
it("rejects unsafe attachment URLs visibly and retries without triggering a download", async () => {
  const callbacks = actions();
  callbacks.getDownloadAttachmentUrl = vi
    .fn()
    .mockResolvedValueOnce({ success: true, data: { url: "javascript:alert(1)" } })
    .mockResolvedValueOnce({ success: false, error: "Storage unavailable" });
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  const data = page();
  data.documents[0].filePath = "terms.pdf";
  render(<MemberDocumentHub page={data} actions={callbacks} loadPage={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Download" }));
  await screen.findByText("Document URL is unavailable.");
  fireEvent.click(screen.getByRole("button", { name: "Download" }));
  await screen.findByText("Storage unavailable");
  expect(download).not.toHaveBeenCalled();
  download.mockRestore();
});
it("exposes signed-copy receipts from the initial API page", () => {
  const data = page();
  data.documents[0].isSigned = true;
  data.documents[0].signatureId = "existing-signature";
  render(<MemberDocumentHub page={data} actions={actions()} loadPage={vi.fn()} />);
  expect(screen.getByText("Signed", { exact: true })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Download signed copy of Camp agreement" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Sign Now" })).toBeNull();
});
it("ignores a read superseded by a newer host page", async () => {
  let resolveRead: (page: MemberDocumentPage) => void = () => undefined;
  const loadPage = vi.fn(
    () =>
      new Promise<MemberDocumentPage>((resolve) => {
        resolveRead = resolve;
      }),
  );
  const callbacks = actions();
  const props = { actions: callbacks, loadPage };
  const { rerender } = render(<MemberDocumentHub {...props} page={page()} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign Now" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm signature" }));
  await waitFor(() => expect(loadPage).toHaveBeenCalledTimes(1));
  const next = page();
  next.documents[0].name = "New canonical agreement";
  rerender(<MemberDocumentHub {...props} page={next} />);
  await act(async () => {
    resolveRead(page());
  });
  expect(screen.getByRole("heading", { name: "New canonical agreement" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Camp agreement" })).toBeNull();
});
