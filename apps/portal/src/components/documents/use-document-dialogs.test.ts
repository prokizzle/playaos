// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Document } from "./types";
import { useDocumentDialogs } from "./use-document-dialogs";

function makeDoc(id: string): Document {
  return {
    id,
    name: `Doc ${id}`,
    description: null,
    document_type: "waiver",
    deadline: null,
    file_path: null,
    is_signed: false,
    signed_at: null,
  };
}

describe("useDocumentDialogs", () => {
  it("starts with all dialogs closed and past-year collapsed", () => {
    const { result } = renderHook(() => useDocumentDialogs());
    expect(result.current.signingDoc).toBeNull();
    expect(result.current.viewingDoc).toBeNull();
    expect(result.current.previewDoc).toBeNull();
    expect(result.current.pastYearOpen).toBe(false);
  });

  it("opens and closes the sign dialog", () => {
    const { result } = renderHook(() => useDocumentDialogs());
    const doc = makeDoc("a");

    act(() => result.current.openSign(doc));
    expect(result.current.signingDoc).toBe(doc);

    act(() => result.current.closeSign());
    expect(result.current.signingDoc).toBeNull();
  });

  it("opens and closes the view dialog", () => {
    const { result } = renderHook(() => useDocumentDialogs());
    const doc = makeDoc("b");

    act(() => result.current.openView(doc));
    expect(result.current.viewingDoc).toBe(doc);

    act(() => result.current.closeView());
    expect(result.current.viewingDoc).toBeNull();
  });

  it("opens and closes the preview dialog", () => {
    const { result } = renderHook(() => useDocumentDialogs());
    const doc = makeDoc("c");

    act(() => result.current.openPreview(doc));
    expect(result.current.previewDoc).toBe(doc);

    act(() => result.current.closePreview());
    expect(result.current.previewDoc).toBeNull();
  });

  it("toggles the past-year section", () => {
    const { result } = renderHook(() => useDocumentDialogs());

    act(() => result.current.togglePastYear());
    expect(result.current.pastYearOpen).toBe(true);

    act(() => result.current.togglePastYear());
    expect(result.current.pastYearOpen).toBe(false);
  });
});
