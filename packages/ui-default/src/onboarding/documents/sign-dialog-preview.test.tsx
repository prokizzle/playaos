import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { SignDialog } from "./sign-dialog";

vi.mock("../flow-context", () => ({ useOnboardingNavigation: () => ({ reportError: vi.fn() }) }));
vi.mock("./signature-form-fields", () => ({
  SignatureFormFields: (props: {
    onSignatureChange: (value: string) => void;
    onAgreedChange: (value: boolean) => void;
  }) => (
    <button
      type="button"
      onClick={() => {
        props.onSignatureChange("data:image/png;base64,signed");
        props.onAgreedChange(true);
      }}
    >
      Fill signature
    </button>
  ),
}));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
});
it("blocks signing until a failed file lookup is retried successfully and resets for another document", async () => {
  const download = vi
    .fn()
    .mockResolvedValueOnce({ success: false, error: "Unavailable" })
    .mockResolvedValueOnce({ success: true, data: { url: "https://example.com/terms.pdf" } })
    .mockResolvedValueOnce({ success: false, error: "Other unavailable" });
  const sign = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "sig" } });
  const props = {
    open: true,
    onOpenChange: vi.fn(),
    defaultLegalName: "Member",
    actions: { sign },
    getDownloadUrl: download,
  };
  const { rerender } = render(
    <SignDialog
      {...props}
      document={{ id: "first", name: "Terms", description: null, content: { kind: "file", filePath: "first.pdf" } }}
    />,
  );
  fireEvent.click(screen.getByText("Fill signature"));
  await screen.findByText("Unavailable");
  expect(screen.getByRole("button", { name: "Sign document" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Retry document" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Sign document" })).toHaveProperty("disabled", false));
  rerender(
    <SignDialog
      {...props}
      document={{
        id: "second",
        name: "Other terms",
        description: null,
        content: { kind: "file", filePath: "second.pdf" },
      }}
    />,
  );
  expect(screen.getByRole("button", { name: "Sign document" })).toHaveProperty("disabled", true);
  await screen.findByText("Other unavailable");
  expect(sign).not.toHaveBeenCalled();
});
it("rejects unsafe signed-copy URLs and prepares a safe link without opening a popup", async () => {
  const openWindow = vi.spyOn(window, "open").mockImplementation(() => null);
  const getSignedCopyUrl = vi
    .fn()
    .mockResolvedValueOnce({ success: true, data: { url: "javascript:alert(1)" } })
    .mockResolvedValueOnce({ success: true, data: { url: "https://example.com/signed.pdf" } });
  render(
    <SignDialog
      document={{
        id: "contract",
        name: "Agreement",
        description: null,
        content: { kind: "html", htmlContent: "<p>Terms</p>" },
      }}
      open
      onOpenChange={vi.fn()}
      defaultLegalName="Member"
      actions={{ sign: vi.fn().mockResolvedValue({ success: true, data: { signatureId: "signature" } }) }}
      getSignedCopyUrl={getSignedCopyUrl}
    />,
  );
  fireEvent.click(screen.getByText("Fill signature"));
  fireEvent.click(screen.getByRole("button", { name: "Sign contract" }));
  const download = await screen.findByRole("button", { name: "Download Signed PDF" });
  fireEvent.click(download);
  await screen.findByText("Failed to load signed document");
  expect(screen.queryByRole("link", { name: "Open signed copy" })).toBeNull();
  fireEvent.click(download);
  expect(await screen.findByRole("link", { name: "Open signed copy" })).toHaveAttribute(
    "href",
    "https://example.com/signed.pdf",
  );
  expect(openWindow).not.toHaveBeenCalled();
  openWindow.mockRestore();
});
