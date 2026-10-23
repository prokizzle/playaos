import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const upload = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ storage: { from: () => ({ upload }) } }) }));
vi.mock("react-dropzone", () => ({ useDropzone: () => ({}) }));

import { useSupabaseUpload } from "./use-supabase-upload";

describe("upload callback", () => {
  it("keeps upload state and returned paths while bypassing legacy storage", async () => {
    const uploadFile = vi.fn().mockResolvedValue({ path: "org/guide.pdf" });
    const { result } = renderHook(() => useSupabaseUpload({ bucketName: "documents", uploadFile }));
    const file = Object.assign(new File(["pdf"], "guide.pdf", { type: "application/pdf" }), { errors: [] });
    act(() => result.current.setFiles([file]));
    await act(async () => {
      await expect(result.current.onUpload()).resolves.toEqual({
        successes: [{ name: "guide.pdf", path: "org/guide.pdf" }],
        errors: [],
      });
    });
    expect(uploadFile).toHaveBeenCalledWith(file);
    expect(upload).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.isSuccess).toBe(true);
  });

  it("reports callback errors and releases loading state for retry", async () => {
    const uploadFile = vi.fn().mockRejectedValue(new Error("Storage unavailable"));
    const { result } = renderHook(() => useSupabaseUpload({ bucketName: "documents", uploadFile }));
    act(() => result.current.setFiles([Object.assign(new File(["pdf"], "guide.pdf"), { errors: [] })]));
    await act(async () => {
      await result.current.onUpload();
    });
    expect(result.current.errors).toEqual([{ name: "guide.pdf", message: "Storage unavailable", path: undefined }]);
    expect(result.current.loading).toBe(false);
  });
});
