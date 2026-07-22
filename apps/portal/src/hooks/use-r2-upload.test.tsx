// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { type FileWithPreview, useR2Upload } from "./use-r2-upload";

const makeFile = (name: string, preview: string): FileWithPreview => {
  const file = new File(["data"], name, { type: "application/pdf" }) as FileWithPreview;
  file.preview = preview;
  file.errors = [];
  return file;
};

describe("useR2Upload preview URL revocation", () => {
  const revokeObjectURL = vi.fn();
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    revokeObjectURL.mockClear();
    URL.createObjectURL = vi.fn((_: Blob) => `blob:${Math.random()}`);
    URL.revokeObjectURL = revokeObjectURL;
  });

  afterAll(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("revokes the preview of a file removed via setFiles", () => {
    const { result } = renderHook(() => useR2Upload({ bucketName: "documents", maxFiles: 2 }));
    const a = makeFile("a.pdf", "blob:a");
    const b = makeFile("b.pdf", "blob:b");

    act(() => result.current.setFiles([a, b]));
    expect(revokeObjectURL).not.toHaveBeenCalled();

    act(() => result.current.setFiles([b]));
    expect(revokeObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:a");
  });

  it("revokes all previews on reset", () => {
    const { result } = renderHook(() => useR2Upload({ bucketName: "documents", maxFiles: 2 }));

    act(() => result.current.setFiles([makeFile("a.pdf", "blob:a"), makeFile("b.pdf", "blob:b")]));
    act(() => result.current.reset());

    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:a");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:b");
  });

  it("revokes remaining previews on unmount", () => {
    const { result, unmount } = renderHook(() => useR2Upload({ bucketName: "documents" }));

    act(() => result.current.setFiles([makeFile("a.pdf", "blob:a")]));
    unmount();

    expect(revokeObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:a");
  });
});
