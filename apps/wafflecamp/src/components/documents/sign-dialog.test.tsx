import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DocumentContent } from "@/types/documents";

import type { SignDialogProps } from "./sign-dialog";

const noop = () => undefined;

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

vi.mock("@/components/documents/signature-pad", () => ({
  SignaturePad: ({ onSignatureChange }: { onSignatureChange: (url: string | null) => void }) => (
    <div data-testid="signature-pad">
      <button type="button" onClick={() => onSignatureChange("data:image/png;base64,test")}>
        Mock Sign
      </button>
    </div>
  ),
}));

vi.mock("@/components/documents/document-preview-body", () => ({
  DocumentPreviewBody: ({ fileName }: { fileName: string }) => <div data-testid="document-preview">{fileName}</div>,
}));

// Lazy import so mocks are registered first
const { SignDialog } = await import("./sign-dialog");

function makeProps(overrides: Partial<SignDialogProps> & { content: DocumentContent }): SignDialogProps {
  const { content, ...rest } = overrides;
  return {
    document: {
      id: "doc-1",
      name: "Test Document",
      description: "A test description",
      content,
    },
    open: true,
    onOpenChange: vi.fn(),
    actions: {
      sign: vi.fn().mockResolvedValue({ success: true, data: { signatureId: "test-sig" } }),
    },
    ...rest,
  };
}

beforeEach(installDialogMocks);
afterEach(() => {
  cleanup();
  uninstallDialogMocks();
});

describe("SignDialog", () => {
  describe("html content", () => {
    it("renders sanitized HTML inline", () => {
      const props = makeProps({
        content: { kind: "html", htmlContent: "<p>Contract terms here</p>" },
      });

      render(<SignDialog {...props} />);

      expect(screen.getByText("Contract terms here")).toBeTruthy();
      expect(screen.queryByTestId("document-preview")).toBeNull();
    });

    it("uses wide layout with max-w-3xl modal box", () => {
      const props = makeProps({
        content: { kind: "html", htmlContent: "<p>Terms</p>" },
      });

      const { container } = render(<SignDialog {...props} />);

      const modalBox = container.querySelector(".modal-box");
      expect(modalBox?.className).toContain("max-w-3xl");
    });
  });

  describe("file content", () => {
    it("renders DocumentPreviewBody with file name", () => {
      const props = makeProps({
        content: { kind: "file", filePath: "documents/contract.pdf" },
      });

      render(<SignDialog {...props} />);

      const preview = screen.getByTestId("document-preview");
      expect(preview.textContent).toContain("Test Document");
    });

    it("uses wide layout with max-w-5xl modal box", () => {
      const props = makeProps({
        content: { kind: "file", filePath: "documents/contract.pdf" },
      });

      const { container } = render(<SignDialog {...props} />);

      const modalBox = container.querySelector(".modal-box");
      expect(modalBox?.className).toContain("max-w-5xl");
    });
  });

  describe("external content", () => {
    it("renders DocumentPreviewBody for external URL", () => {
      const props = makeProps({
        content: { kind: "external", externalUrl: "https://example.com/doc" },
      });

      render(<SignDialog {...props} />);

      expect(screen.getByTestId("document-preview")).toBeTruthy();
    });
  });

  describe("none content (compact layout)", () => {
    it("renders compact layout with description", () => {
      const props = makeProps({
        content: { kind: "none" },
      });

      const { container } = render(<SignDialog {...props} />);

      expect(screen.getByText("A test description")).toBeTruthy();
      expect(screen.queryByTestId("document-preview")).toBeNull();
      // Compact layout uses max-w-lg
      const modalBox = container.querySelector(".modal-box");
      expect(modalBox?.className).toContain("max-w-lg");
    });
  });

  describe("readOnly mode", () => {
    it("hides signature form and shows Close button", () => {
      const props = makeProps({
        content: { kind: "html", htmlContent: "<p>Read-only contract</p>" },
        readOnly: true,
      });

      render(<SignDialog {...props} />);

      expect(screen.getByText("Read-only contract")).toBeTruthy();
      expect(screen.queryByTestId("signature-pad")).toBeNull();
      // readOnly shows "Close" instead of "Cancel" on the footer button
      expect(screen.getByText("Close")).toBeTruthy();
      // No sign button in readOnly mode
      const allButtons = screen.getAllByRole("button");
      const signButtons = allButtons.filter((btn) => /^sign/i.test(btn.textContent ?? ""));
      expect(signButtons).toHaveLength(0);
    });
  });

  describe("signing flow", () => {
    it("calls sign action with correct arguments", async () => {
      const signMock = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "test-sig" } });
      const props = makeProps({
        content: { kind: "none" },
        actions: { sign: signMock },
      });

      render(<SignDialog {...props} />);

      // Fill legal name
      const nameInput = screen.getByPlaceholderText("Your full legal name");
      fireEvent.change(nameInput, { target: { value: "John Doe" } });

      // Click mock sign button to set signature
      fireEvent.click(screen.getByText("Mock Sign"));

      // Check agree checkbox
      const checkbox = screen.getByRole("checkbox");
      fireEvent.click(checkbox);

      // Click sign button
      const signButton = screen.getByRole("button", { name: /sign document/i });
      fireEvent.click(signButton);

      // Wait for async sign to complete
      await vi.waitFor(() => {
        expect(signMock).toHaveBeenCalledWith("doc-1", "data:image/png;base64,test", "John Doe");
      });
    });

    it("pre-fills legal name from defaultLegalName prop", () => {
      const content: DocumentContent = { kind: "none" };

      render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: vi.fn() }}
          defaultLegalName="Jane Doe"
        />,
      );

      const input = screen.getByLabelText("Legal Name") as HTMLInputElement;
      expect(input.value).toBe("Jane Doe");
    });

    it("shows success view after successful sign", async () => {
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "sig-123" } });

      render(
        <SignDialog
          document={{ id: "d1", name: "Waiver", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
        />,
      );

      // Fill required fields using the mock SignaturePad's "Mock Sign" button
      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      await waitFor(() => {
        expect(screen.getByText("Document Signed!")).toBeTruthy();
      });
      expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
    });

    it("shows error message when sign action returns failure", async () => {
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn().mockResolvedValue({ success: false, error: "Signing failed" });

      render(
        <SignDialog
          document={{ id: "d1", name: "Waiver", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      await waitFor(() => {
        expect(screen.getByText("Signing failed")).toBeTruthy();
      });
    });

    it("shows error message when sign action throws an exception", async () => {
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn().mockRejectedValue(new Error("Network error"));

      render(
        <SignDialog
          document={{ id: "d1", name: "Waiver", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      await waitFor(() => {
        expect(screen.getByText("Network error")).toBeTruthy();
      });
    });

    it("shows generic error when sign action throws a non-Error value", async () => {
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn().mockRejectedValue("something bad");

      render(
        <SignDialog
          document={{ id: "d1", name: "Waiver", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      await waitFor(() => {
        expect(screen.getByText("Failed to sign document")).toBeTruthy();
      });
    });

    it("sign button is disabled when legalName is empty", () => {
      const props = makeProps({ content: { kind: "none" } });
      render(<SignDialog {...props} />);

      // No name, no signature, not agreed — button should be disabled
      const signBtn = screen.getByRole("button", { name: /sign document/i });
      expect(signBtn.hasAttribute("disabled")).toBe(true);
    });

    it("sign button is disabled when not agreed even if name and signature are set", () => {
      const content: DocumentContent = { kind: "none" };
      render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: vi.fn() }}
        />,
      );

      fireEvent.change(screen.getByLabelText("Legal Name"), { target: { value: "Jane Doe" } });
      fireEvent.click(screen.getByText("Mock Sign"));
      // Do NOT check the agree checkbox

      const signBtn = screen.getByRole("button", { name: /sign document/i });
      expect(signBtn.hasAttribute("disabled")).toBe(true);
    });
  });

  describe("open/closed state", () => {
    it("does not show modal content when open=false", () => {
      const content: DocumentContent = { kind: "none" };
      render(
        <SignDialog
          document={{ id: "d1", name: "Test Doc", description: null, content }}
          open={false}
          onOpenChange={noop}
        />,
      );

      // dialog exists in DOM but is not shown (showModal was not called)
      const dialog = document.querySelector("dialog");
      expect(dialog).toBeTruthy();
      expect(dialog?.hasAttribute("open")).toBe(false);
    });

    it("calls onOpenChange(false) when Cancel is clicked", async () => {
      const onOpenChange = vi.fn();
      const content: DocumentContent = { kind: "none" };
      render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={onOpenChange}
          actions={{ sign: vi.fn() }}
        />,
      );

      fireEvent.click(screen.getByText("Cancel"));
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("calls onOpenChange(false) when close button (✕) is clicked", () => {
      const onOpenChange = vi.fn();
      const content: DocumentContent = { kind: "none" };
      render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={onOpenChange}
          actions={{ sign: vi.fn() }}
        />,
      );

      fireEvent.click(screen.getByLabelText("Close"));
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  describe("wide layout for html content", () => {
    it("shows 'Sign: DocumentName' title for html content", () => {
      const props = makeProps({ content: { kind: "html", htmlContent: "<p>Terms</p>" } });
      render(<SignDialog {...props} />);
      expect(screen.getByText("Sign: Test Document")).toBeTruthy();
    });

    it("shows 'Sign document' title for file content", () => {
      const props = makeProps({ content: { kind: "file", filePath: "doc.pdf" } });
      render(<SignDialog {...props} />);
      // Wide layout for file shows "Sign document" in header
      const headings = screen.getAllByText("Sign document");
      expect(headings.length).toBeGreaterThan(0);
    });

    it("uses 'Sign contract' label for html sign button", () => {
      const props = makeProps({ content: { kind: "html", htmlContent: "<p>Contract</p>" } });
      render(<SignDialog {...props} />);
      expect(screen.getByRole("button", { name: /sign contract/i })).toBeTruthy();
    });

    it("shows document description in file layout when provided", () => {
      const props = makeProps({
        content: { kind: "file", filePath: "doc.pdf" },
        document: {
          id: "doc-2",
          name: "NDA",
          description: "Non-disclosure agreement",
          content: { kind: "file", filePath: "doc.pdf" },
        },
      });
      render(<SignDialog {...props} />);
      expect(screen.getByText("Non-disclosure agreement")).toBeTruthy();
    });

    it("readOnly=true hides sign button in wide html layout", () => {
      const props = makeProps({
        content: { kind: "html", htmlContent: "<p>Terms</p>" },
        readOnly: true,
      });
      render(<SignDialog {...props} />);

      const allButtons = screen.getAllByRole("button");
      const signButtons = allButtons.filter((btn) => /^sign/i.test(btn.textContent ?? ""));
      expect(signButtons).toHaveLength(0);
    });

    it("readOnly=true shows Close button in wide html layout", () => {
      const props = makeProps({
        content: { kind: "html", htmlContent: "<p>Terms</p>" },
        readOnly: true,
      });
      render(<SignDialog {...props} />);
      expect(screen.getByText("Close")).toBeTruthy();
    });
  });

  describe("success view with download", () => {
    it("shows Download Signed PDF button after signing when getSignedCopyUrl is provided", async () => {
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "sig-999" } });
      const getSignedCopyUrl = vi.fn().mockResolvedValue({ success: true, data: { url: "https://example.com/pdf" } });

      render(
        <SignDialog
          document={{ id: "d1", name: "Waiver", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
          getSignedCopyUrl={getSignedCopyUrl}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      await waitFor(() => {
        expect(screen.getByText("Download Signed PDF")).toBeTruthy();
      });
    });

    it("does not show Download button when getSignedCopyUrl is not provided", async () => {
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "sig-999" } });

      render(
        <SignDialog
          document={{ id: "d1", name: "Waiver", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      await waitFor(() => {
        expect(screen.getByText("Document Signed!")).toBeTruthy();
      });
      expect(screen.queryByText("Download Signed PDF")).toBeNull();
    });
  });

  describe("external content", () => {
    it("uses wide layout with max-w-5xl for external content", () => {
      const props = makeProps({
        content: { kind: "external", externalUrl: "https://example.com/doc" },
      });

      const { container } = render(<SignDialog {...props} />);

      const modalBox = container.querySelector(".modal-box");
      expect(modalBox?.className).toContain("max-w-5xl");
    });
  });

  describe("handleClose guards", () => {
    it("does not close when loading is true and force is not set", async () => {
      const onOpenChange = vi.fn();
      const content: DocumentContent = { kind: "none" };
      // Use a sign action that never resolves to keep loading=true
      const signAction = vi.fn(() => new Promise<never>(() => undefined));

      render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={onOpenChange}
          actions={{ sign: signAction }}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));

      // Click sign to start loading
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      // While loading, Cancel button is disabled and close button is disabled
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(true);
      });

      // onOpenChange should NOT have been called (loading blocks close)
      expect(onOpenChange).not.toHaveBeenCalled();
    });

    it("Done button calls handleClose(true) which closes even if loading", async () => {
      const onOpenChange = vi.fn();
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "sig-abc" } });

      render(
        <SignDialog
          document={{ id: "d1", name: "Waiver", description: null, content }}
          open={true}
          onOpenChange={onOpenChange}
          actions={{ sign: signAction }}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
      });

      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  describe("handleDownloadSignedCopy", () => {
    it("opens signed copy in new tab when download succeeds", async () => {
      const windowOpenSpy = vi.spyOn(window, "open").mockImplementation(() => null);
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "sig-dl" } });
      const getSignedCopyUrl = vi
        .fn()
        .mockResolvedValue({ success: true, data: { url: "https://example.com/signed.pdf" } });

      render(
        <SignDialog
          document={{ id: "d1", name: "Waiver", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
          getSignedCopyUrl={getSignedCopyUrl}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      await waitFor(() => {
        expect(screen.getByText("Download Signed PDF")).toBeTruthy();
      });

      fireEvent.click(screen.getByText("Download Signed PDF"));

      await waitFor(() => {
        expect(windowOpenSpy).toHaveBeenCalledWith("https://example.com/signed.pdf", "_blank", "noopener,noreferrer");
      });

      windowOpenSpy.mockRestore();
    });

    it("shows error when getSignedCopyUrl returns failure", async () => {
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "sig-fail" } });
      const getSignedCopyUrl = vi.fn().mockResolvedValue({ success: false, error: "URL generation failed" });

      render(
        <SignDialog
          document={{ id: "d1", name: "Waiver", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
          getSignedCopyUrl={getSignedCopyUrl}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      await waitFor(() => {
        expect(screen.getByText("Download Signed PDF")).toBeTruthy();
      });

      fireEvent.click(screen.getByText("Download Signed PDF"));

      await waitFor(() => {
        expect(screen.getByText("Failed to load signed document")).toBeTruthy();
      });
    });

    it("shows error when getSignedCopyUrl throws an exception", async () => {
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "sig-throw" } });
      const getSignedCopyUrl = vi.fn().mockRejectedValue(new Error("Download exploded"));

      render(
        <SignDialog
          document={{ id: "d1", name: "Waiver", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
          getSignedCopyUrl={getSignedCopyUrl}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      await waitFor(() => {
        expect(screen.getByText("Download Signed PDF")).toBeTruthy();
      });

      fireEvent.click(screen.getByText("Download Signed PDF"));

      await waitFor(() => {
        expect(screen.getByText("Failed to load signed document")).toBeTruthy();
      });
    });
  });

  describe("handleSign early return guards", () => {
    it("does nothing when readOnly=true even if all fields are filled", async () => {
      const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "x" } });
      const content: DocumentContent = { kind: "none" };

      render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
          readOnly={true}
        />,
      );

      // readOnly hides the sign button entirely — sign action should never be called
      const allButtons = screen.getAllByRole("button");
      const signButtons = allButtons.filter((btn) => /sign/i.test(btn.textContent ?? ""));
      expect(signButtons).toHaveLength(0);
      expect(signAction).not.toHaveBeenCalled();
    });

    it("does nothing when no actions prop is provided", () => {
      const content: DocumentContent = { kind: "none" };

      render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          // no actions prop
        />,
      );

      // Without actions, sign button should be disabled
      const signBtn = screen.getByRole("button", { name: /sign document/i });
      expect(signBtn.hasAttribute("disabled")).toBe(true);
    });
  });

  describe("onCancel event handler", () => {
    it("prevents default on cancel event when loading", async () => {
      const content: DocumentContent = { kind: "none" };
      const signAction = vi.fn(() => new Promise<never>(() => undefined));

      const { container } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

      // While loading, fire cancel event on dialog
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(true);
      });

      const dialog = container.querySelector("dialog")!;
      const cancelEvent = new Event("cancel", { bubbles: true, cancelable: true });
      dialog.dispatchEvent(cancelEvent);

      // defaultPrevented means the handler called event.preventDefault()
      expect(cancelEvent.defaultPrevented).toBe(true);
    });

    it("does not prevent default on cancel event when not loading", () => {
      const content: DocumentContent = { kind: "none" };

      const { container } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: vi.fn() }}
        />,
      );

      const dialog = container.querySelector("dialog")!;
      const cancelEvent = new Event("cancel", { bubbles: true, cancelable: true });
      dialog.dispatchEvent(cancelEvent);

      expect(cancelEvent.defaultPrevented).toBe(false);
    });
  });

  describe("fallback getDownloadUrl", () => {
    it("uses fallback download URL function when getDownloadUrl is not provided (file content)", () => {
      const props = makeProps({
        content: { kind: "file", filePath: "documents/contract.pdf" },
        // No getDownloadUrl prop — fallback is used
      });

      render(<SignDialog {...props} />);

      // DocumentPreviewBody is rendered — verifies fallback resolvedGetDownloadUrl is passed down
      expect(screen.getByTestId("document-preview")).toBeTruthy();
    });
  });

  describe("open/closed state transitions", () => {
    it("calls showModal when open transitions from false to true", () => {
      const content: DocumentContent = { kind: "none" };
      const showModalSpy = vi.spyOn(HTMLDialogElement.prototype, "showModal");

      const { rerender } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={false}
          onOpenChange={noop}
        />,
      );

      rerender(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
        />,
      );

      expect(showModalSpy).toHaveBeenCalled();
    });

    it("resets legalName to defaultLegalName when dialog reopens", () => {
      const content: DocumentContent = { kind: "none" };

      const { rerender } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={false}
          onOpenChange={noop}
          defaultLegalName="Alice"
        />,
      );

      rerender(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          defaultLegalName="Alice"
        />,
      );

      const input = screen.getByLabelText("Legal Name") as HTMLInputElement;
      expect(input.value).toBe("Alice");
    });

    it("skips showModal when dialog is already open (line 90 false branch)", () => {
      // Start open=true so showModal is called once, then rerender with open=true again
      const content: DocumentContent = { kind: "none" };
      const showModalSpy = vi.spyOn(HTMLDialogElement.prototype, "showModal");

      const { rerender } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
        />,
      );

      const callsBefore = showModalSpy.mock.calls.length;

      // Rerender with the dialog ref already open — should skip showModal
      rerender(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          defaultLegalName="Bob"
        />,
      );

      // showModal should not have been called again since dialog is already open
      expect(showModalSpy.mock.calls.length).toBe(callsBefore);
    });

    it("skips close() when dialog is already closed (line 94 false branch)", () => {
      // Start open=false — no showModal. Transition to open=false again (via rerender).
      const content: DocumentContent = { kind: "none" };
      const closeSpy = vi.spyOn(HTMLDialogElement.prototype, "close");

      const { rerender } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={false}
          onOpenChange={noop}
        />,
      );

      // Rerender still closed — should not call close() since dialog was never open
      rerender(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={false}
          onOpenChange={noop}
        />,
      );

      expect(closeSpy).not.toHaveBeenCalled();
    });
  });

  describe("wide layout onCancel handler", () => {
    it("prevents default cancel when loading in html (wide) layout", async () => {
      const content: DocumentContent = { kind: "html", htmlContent: "<p>Terms</p>" };
      const signAction = vi.fn(() => new Promise<never>(() => undefined));

      const { container } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign contract/i }));

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(true);
      });

      const dialog = container.querySelector("dialog")!;
      const cancelEvent = new Event("cancel", { bubbles: true, cancelable: true });
      dialog.dispatchEvent(cancelEvent);

      expect(cancelEvent.defaultPrevented).toBe(true);
    });

    it("does not prevent cancel when not loading in html (wide) layout", () => {
      const content: DocumentContent = { kind: "html", htmlContent: "<p>Terms</p>" };

      const { container } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: vi.fn() }}
        />,
      );

      const dialog = container.querySelector("dialog")!;
      const cancelEvent = new Event("cancel", { bubbles: true, cancelable: true });
      dialog.dispatchEvent(cancelEvent);

      expect(cancelEvent.defaultPrevented).toBe(false);
    });
  });

  describe("onClose handler and handleClose guard", () => {
    it("compact layout onClose fires handleClose and calls onOpenChange (line 302)", () => {
      const content: DocumentContent = { kind: "none" };
      const onOpenChange = vi.fn();

      const { container } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={onOpenChange}
          actions={{ sign: vi.fn() }}
        />,
      );

      const dialog = container.querySelector("dialog")!;
      fireEvent(dialog, new Event("close", { bubbles: false }));

      expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("wide layout onClose fires handleClose and calls onOpenChange (line 352)", () => {
      const content: DocumentContent = { kind: "html", htmlContent: "<p>Terms</p>" };
      const onOpenChange = vi.fn();

      const { container } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={onOpenChange}
          actions={{ sign: vi.fn() }}
        />,
      );

      const dialog = container.querySelector("dialog")!;
      fireEvent(dialog, new Event("close", { bubbles: false }));

      expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it("handleClose returns early when loading and force is false (line 113)", async () => {
      const content: DocumentContent = { kind: "html", htmlContent: "<p>Terms</p>" };
      const signAction = vi.fn(() => new Promise<never>(() => undefined));
      const onOpenChange = vi.fn();

      const { container } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={onOpenChange}
          actions={{ sign: signAction }}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign contract/i }));

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(true);
      });

      // Fire the close event while loading — handleClose() is called without force, loading=true
      // so it hits line 113 `return;` without calling onOpenChange
      onOpenChange.mockClear();
      const dialog = container.querySelector("dialog")!;
      fireEvent(dialog, new Event("close", { bubbles: false }));

      expect(onOpenChange).not.toHaveBeenCalled();
    });
  });

  describe("wide layout success view (B44 arm0 L371)", () => {
    it("shows success view after signing in wide html layout", async () => {
      const content: DocumentContent = { kind: "html", htmlContent: "<p>Contract terms</p>" };
      const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "sig-wide" } });

      render(
        <SignDialog
          document={{ id: "d1", name: "Contract", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
        />,
      );

      await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
      await userEvent.click(screen.getByText("Mock Sign"));
      await userEvent.click(screen.getByRole("checkbox"));
      await userEvent.click(screen.getByRole("button", { name: /sign contract/i }));

      await waitFor(() => {
        expect(screen.getByText("Document Signed!")).toBeTruthy();
      });
      expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
    });
  });

  describe("handleSign guard via disabled button (B14 arm0 L121)", () => {
    it("handleSign returns early when sign button clicked while disabled (conditions not met)", () => {
      const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "x" } });
      const content: DocumentContent = { kind: "none" };

      render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
          actions={{ sign: signAction }}
        />,
      );

      // No name / no signature / not agreed → canSign=false → button is disabled
      const signBtn = screen.getByRole("button", { name: /sign document/i });
      expect(signBtn.hasAttribute("disabled")).toBe(true);

      // fireEvent.click dispatches a raw DOM click that reaches React's event delegation
      // even on disabled buttons — handleSign runs but returns early before calling sign
      fireEvent.click(signBtn);

      expect(signAction).not.toHaveBeenCalled();
    });
  });

  describe("triggerElementRef null path (B8 arm1 L89)", () => {
    it("sets triggerElementRef to null when activeElement is not an HTMLElement", () => {
      const content: DocumentContent = { kind: "none" };

      // Override document.activeElement to return null (not an HTMLElement → arm1 of cond-expr)
      const originalDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, "activeElement")!;
      Object.defineProperty(Document.prototype, "activeElement", {
        get: () => null,
        configurable: true,
      });

      try {
        const { rerender } = render(
          <SignDialog
            document={{ id: "d1", name: "Test", description: null, content }}
            open={false}
            onOpenChange={noop}
          />,
        );

        // Transition open=false → open=true fires the effect that captures activeElement
        rerender(
          <SignDialog
            document={{ id: "d1", name: "Test", description: null, content }}
            open={true}
            onOpenChange={noop}
          />,
        );

        // Should render without error; arm1 (null path) was taken
        expect(screen.getByRole("dialog")).toBeTruthy();
      } finally {
        Object.defineProperty(Document.prototype, "activeElement", originalDescriptor);
      }
    });
  });

  describe("open→close transition (B10 arm0 L94, B5 arm0 L79)", () => {
    it("calls close() when open prop transitions from true to false", () => {
      const content: DocumentContent = { kind: "none" };
      const closeSpy = vi.spyOn(HTMLDialogElement.prototype, "close");

      const { rerender } = render(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={true}
          onOpenChange={noop}
        />,
      );

      // Dialog is now open (showModal was called, open attribute set)
      const dialog = document.querySelector("dialog")!;
      expect(dialog.hasAttribute("open")).toBe(true);

      rerender(
        <SignDialog
          document={{ id: "d1", name: "Test", description: null, content }}
          open={false}
          onOpenChange={noop}
        />,
      );

      // B10 arm0: dialogRef.current?.open was true → close() called
      expect(closeSpy).toHaveBeenCalled();
    });
  });
});
