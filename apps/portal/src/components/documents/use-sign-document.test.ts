// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { useSignDocument } from "./use-sign-document";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

function setup(overrides: Partial<Parameters<typeof useSignDocument>[0]> = {}) {
  const sign = overrides.sign ?? vi.fn().mockResolvedValue({ success: true });
  const onOpenChange = overrides.onOpenChange ?? vi.fn();
  const document = overrides.document ?? { id: "doc-1", requires_esignature: false };
  const utils = renderHook(() => useSignDocument({ document, signerName: "Ada", open: false, onOpenChange, sign }));
  return { ...utils, sign, onOpenChange };
}

describe("useSignDocument", () => {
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

  it("starts not agreed and unable to sign", () => {
    const { result } = setup();
    expect(result.current.agreed).toBe(false);
    expect(result.current.canSign).toBe(false);
  });

  it("can sign once agreed for a non-esignature document", () => {
    const { result } = setup();
    act(() => result.current.setAgreed(true));
    expect(result.current.canSign).toBe(true);
  });

  it("requires both signature and agreement for an esignature document", () => {
    const { result } = setup({ document: { id: "doc-2", requires_esignature: true } });

    act(() => result.current.setAgreed(true));
    expect(result.current.canSign).toBe(false);

    act(() => result.current.setSignatureData({ dataUrl: "data:image/png;base64,x", type: "drawn" }));
    expect(result.current.canSign).toBe(true);
  });

  it("does not call sign when preconditions are unmet (canSign false)", async () => {
    const { result, sign } = setup();
    await act(async () => {
      await result.current.handleSign();
    });
    expect(sign).not.toHaveBeenCalled();
  });

  it("calls sign without signature data for a non-esignature document and closes on success", async () => {
    const { result, sign, onOpenChange } = setup();
    act(() => result.current.setAgreed(true));
    await act(async () => {
      await result.current.handleSign();
    });
    expect(sign).toHaveBeenCalledWith("doc-1");
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("passes signature data for an esignature document", async () => {
    const sign = vi.fn().mockResolvedValue({ success: true });
    const { result } = setup({ document: { id: "doc-3", requires_esignature: true }, sign });
    act(() => result.current.setSignatureData({ dataUrl: "data:image/png;base64,x", type: "typed" }));
    act(() => result.current.setAgreed(true));
    await act(async () => {
      await result.current.handleSign();
    });
    expect(sign).toHaveBeenCalledWith("doc-3", {
      dataUrl: "data:image/png;base64,x",
      type: "typed",
      signerName: "Ada",
    });
  });

  it("surfaces an error from the sign action without closing", async () => {
    const sign = vi.fn().mockResolvedValue({ error: "nope" });
    const onOpenChange = vi.fn();
    const { result } = setup({ sign, onOpenChange });
    act(() => result.current.setAgreed(true));
    await act(async () => {
      await result.current.handleSign();
    });
    expect(result.current.error).toBe("nope");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("handles a thrown error with a generic message", async () => {
    const sign = vi.fn().mockRejectedValue(new Error("boom"));
    const { result } = setup({ sign });
    act(() => result.current.setAgreed(true));
    await act(async () => {
      await result.current.handleSign();
    });
    expect(result.current.error).toBe("Failed to sign document. Please try again.");
  });

  it("resets state on close", () => {
    const { result, onOpenChange } = setup();
    act(() => result.current.setAgreed(true));
    act(() => result.current.handleClose());
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(result.current.agreed).toBe(false);
    expect(result.current.error).toBeNull();
  });
});
