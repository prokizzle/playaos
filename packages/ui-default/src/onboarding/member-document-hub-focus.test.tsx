import type { MemberDocumentPage } from "@playaos/api-client";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { MemberDocumentHub } from "./member-document-hub";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
    this.querySelector<HTMLButtonElement>("button")?.focus();
  };
});
it("restores the hub trigger after a real read-only signing dialog unmounts", async () => {
  const page: MemberDocumentPage = {
    eventId: null,
    defaultLegalName: "Member",
    documents: [
      {
        id: "terms",
        name: "Agreement",
        description: null,
        documentType: "required",
        deadline: null,
        filePath: null,
        externalUrl: null,
        htmlContent: "<p>Terms</p>",
        signatureId: "signed",
        isSigned: true,
        signedAt: null,
      },
    ],
    pastYearGroups: [],
  };
  render(
    <MemberDocumentHub
      page={page}
      loadPage={vi.fn()}
      actions={{ sign: vi.fn(), getDownloadUrl: vi.fn(), getDownloadAttachmentUrl: vi.fn(), getSignedCopyUrl: vi.fn() }}
    />,
  );
  const trigger = screen.getByRole("button", { name: "View" });
  trigger.focus();
  fireEvent.click(trigger);
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(trigger).not.toHaveFocus();
  fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(trigger).toHaveFocus();
});

vi.mock("./documents/signature-form-fields", () => ({
  SignatureFormFields: ({
    onSignatureChange,
    onAgreedChange,
  }: {
    onSignatureChange: (value: string) => void;
    onAgreedChange: (value: boolean) => void;
  }) => (
    <button
      type="button"
      onClick={() => {
        onSignatureChange("data:image/png;base64,signed");
        onAgreedChange(true);
      }}
    >
      Fill signature
    </button>
  ),
}));
it.each([false, true])(
  "returns focus to the stable document card after signing (reload fails: %s)",
  async (reloadFails) => {
    const page: MemberDocumentPage = {
      eventId: null,
      defaultLegalName: "Member",
      documents: [
        {
          id: "terms",
          name: "Agreement",
          description: null,
          documentType: "required",
          deadline: null,
          filePath: null,
          externalUrl: null,
          htmlContent: "<p>Terms</p>",
          signatureId: null,
          isSigned: false,
          signedAt: null,
        },
      ],
      pastYearGroups: [],
    };
    const next: MemberDocumentPage = {
      ...page,
      documents: page.documents.map((document) => ({ ...document, isSigned: true, signatureId: "signature" })),
    };
    render(
      <MemberDocumentHub
        page={page}
        loadPage={reloadFails ? vi.fn().mockRejectedValue(new Error("offline")) : vi.fn().mockResolvedValue(next)}
        actions={{
          sign: vi.fn().mockResolvedValue({ success: true, data: { signatureId: "signature" } }),
          getDownloadUrl: vi.fn(),
          getDownloadAttachmentUrl: vi.fn(),
          getSignedCopyUrl: vi.fn(),
        }}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Sign Now" });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Fill signature" }));
    const confirm = screen.getByRole("button", { name: "Sign contract" });
    confirm.focus();
    fireEvent.click(confirm);
    const done = await screen.findByRole("button", { name: "Done" });
    expect(trigger.isConnected).toBe(false);
    const card = screen.getByRole("article", { name: "Agreement" });
    expect(card).not.toHaveFocus();
    done.focus();
    expect(done).toHaveFocus();
    fireEvent.click(done);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(card).toHaveFocus();
  },
);

it("restores the original resource trigger after the chooser transitions to a real viewer", async () => {
  const page: MemberDocumentPage = {
    eventId: null,
    defaultLegalName: "Member",
    documents: [
      {
        id: "manual",
        name: "Camp manual",
        description: null,
        documentType: "resource",
        deadline: null,
        filePath: null,
        externalUrl: null,
        htmlContent: "<p>Manual</p>",
        signatureId: null,
        isSigned: false,
        signedAt: null,
      },
    ],
    pastYearGroups: [],
  };
  render(
    <MemberDocumentHub
      page={page}
      loadPage={vi.fn()}
      actions={{ sign: vi.fn(), getDownloadUrl: vi.fn(), getDownloadAttachmentUrl: vi.fn(), getSignedCopyUrl: vi.fn() }}
    />,
  );
  const trigger = screen.getByRole("button", { name: "Open" });
  trigger.focus();
  fireEvent.click(trigger);
  const chooser = screen.getByRole("dialog", { name: "Camp manual" });
  fireEvent.click(within(chooser).getByRole("button", { name: "View" }));
  await screen.findByRole("dialog", { name: "Sign: Camp manual" });
  expect(trigger).not.toHaveFocus();
  fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(trigger).toHaveFocus();
});
