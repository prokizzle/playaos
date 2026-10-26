import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { type AvatarEditorOptions, useAvatarEditor } from "./use-avatar-editor";

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function options(): AvatarEditorOptions {
  return {
    open: true,
    image: "/avatar.jpg",
    subjectKey: "A",
    actions: { uploadPhoto: vi.fn().mockResolvedValue({ url: "/saved.jpg" }) },
    onSave: vi.fn(),
    onClose: vi.fn(),
  };
}

it("ignores original reads across A/B/A owner changes, source changes, close and unmount", async () => {
  const first = deferred<string>();
  const second = deferred<string>();
  const third = deferred<string>();
  const fourth = deferred<string>();
  const loadImage = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockReturnValueOnce(third.promise)
    .mockReturnValueOnce(fourth.promise);
  const props = { ...options(), loadImage };
  const { result, rerender, unmount } = renderHook(useAvatarEditor, { initialProps: props });
  await waitFor(() => expect(loadImage).toHaveBeenCalledTimes(1));
  rerender({ ...props, subjectKey: "B" });
  await waitFor(() => expect(loadImage).toHaveBeenCalledTimes(2));
  rerender(props);
  await waitFor(() => expect(loadImage).toHaveBeenCalledTimes(3));
  await act(async () => {
    first.resolve("/old-A.jpg");
    second.resolve("/old-B.jpg");
  });
  expect(result.current.image).toBeNull();
  await act(async () => third.resolve("/current-A.jpg"));
  expect(result.current.image).toBe("/current-A.jpg");
  rerender({ ...props, image: "/new-avatar.jpg" });
  await waitFor(() => expect(loadImage).toHaveBeenCalledTimes(4));
  rerender({ ...props, open: false });
  await act(async () => fourth.resolve("/late.jpg"));
  expect(result.current.image).toBeNull();
  unmount();
});

it("rejects an empty original and ignores old crop callbacks after read retry", async () => {
  const loadImage = vi.fn().mockResolvedValueOnce(" ").mockResolvedValue("/original.jpg");
  const props = { ...options(), loadImage };
  const { result } = renderHook(useAvatarEditor, { initialProps: props });
  const oldReady = result.current.onReady;
  await waitFor(() => expect(result.current.loadFailed).toBe(true));
  await act(async () => {
    await result.current.save();
  });
  expect(props.actions.uploadPhoto).not.toHaveBeenCalled();
  act(() => {
    result.current.retryLoad();
    result.current.retryLoad();
  });
  await waitFor(() => expect(result.current.image).toBe("/original.jpg"));
  act(() => oldReady(async () => new Blob(["old"], { type: "image/jpeg" })));
  await act(async () => {
    await result.current.save();
  });
  expect(props.actions.uploadPhoto).not.toHaveBeenCalled();
  const blob = new Blob(["new"], { type: "image/jpeg" });
  act(() => result.current.onReady(async () => blob));
  await act(async () => {
    await Promise.all([result.current.save(), result.current.save()]);
  });
  expect(props.actions.uploadPhoto).toHaveBeenCalledExactlyOnceWith(blob, undefined);
  expect(loadImage).toHaveBeenCalledTimes(2);
});

it("keeps new file provenance and ignores a pending load replaced by a new file", async () => {
  const pending = deferred<string>();
  const props = { ...options(), loadImage: vi.fn(() => pending.promise) };
  const { result, rerender } = renderHook(useAvatarEditor, { initialProps: props as AvatarEditorOptions });
  await waitFor(() => expect(props.loadImage).toHaveBeenCalledOnce());
  const original = new File(["original"], "new.png", { type: "image/png" });
  rerender({ ...props, image: original, loadImage: undefined });
  await act(async () => pending.resolve("/stale.jpg"));
  expect(result.current.image).toBe(original);
  const blob = new Blob(["avatar"], { type: "image/png" });
  act(() => result.current.onReady(async () => blob));
  await act(async () => {
    await result.current.save();
  });
  expect(props.actions.uploadPhoto).toHaveBeenCalledExactlyOnceWith(blob, original);
});

it("discards an original read completed after unmount", async () => {
  const pending = deferred<string>();
  const props = { ...options(), loadImage: vi.fn(() => pending.promise) };
  const { unmount } = renderHook(useAvatarEditor, { initialProps: props });
  await waitFor(() => expect(props.loadImage).toHaveBeenCalledOnce());
  unmount();
  await act(async () => pending.resolve("/late.jpg"));
  expect(props.actions.uploadPhoto).not.toHaveBeenCalled();
  expect(props.onSave).not.toHaveBeenCalled();
});

it("blocks stale crop callbacks synchronously after a signed image fails and retries only the source read", async () => {
  const loadImage = vi.fn().mockResolvedValueOnce("/expired.jpg").mockResolvedValue("/fresh.jpg");
  const props = { ...options(), loadImage };
  const { result } = renderHook(useAvatarEditor, { initialProps: props });
  await waitFor(() => expect(result.current.image).toBe("/expired.jpg"));
  const stale = result.current;
  const blob = new Blob(["crop"], { type: "image/png" });
  await act(async () => {
    stale.onReady(async () => blob);
    stale.onError("private signed URL failure");
    stale.onReady(async () => blob);
    await stale.save();
  });
  expect(props.actions.uploadPhoto).not.toHaveBeenCalled();
  expect(result.current.image).toBeNull();
  expect(result.current.loadFailed).toBe(true);
  expect(result.current.error).not.toContain("private");
  act(() => result.current.retryLoad());
  await waitFor(() => expect(result.current.image).toBe("/fresh.jpg"));
  await act(async () => {
    stale.onReady(async () => blob);
    await result.current.save();
  });
  expect(props.actions.uploadPhoto).not.toHaveBeenCalled();
  act(() => result.current.onReady(async () => blob));
  await act(async () => {
    await result.current.save();
  });
  expect(props.actions.uploadPhoto).toHaveBeenCalledExactlyOnceWith(blob, undefined);
  expect(loadImage).toHaveBeenCalledTimes(2);
});

it("still reconciles an upload acknowledgment after a signed source reports an error", async () => {
  const upload = deferred<{ url: string }>();
  const props = {
    ...options(),
    loadImage: async () => "/original.jpg",
    actions: { uploadPhoto: vi.fn(() => upload.promise) },
  };
  const { result } = renderHook(useAvatarEditor, { initialProps: props });
  await waitFor(() => expect(result.current.image).toBe("/original.jpg"));
  act(() => result.current.onReady(async () => new Blob(["crop"], { type: "image/png" })));
  let saving: Promise<void> | undefined;
  act(() => {
    saving = result.current.save();
  });
  await waitFor(() => expect(props.actions.uploadPhoto).toHaveBeenCalledOnce());
  act(() => result.current.onError());
  await act(async () => {
    upload.resolve({ url: "/saved.jpg" });
    await saving;
  });
  expect(props.onSave).toHaveBeenCalledWith("/saved.jpg");
  expect(props.onClose).toHaveBeenCalledOnce();
});

it.each(["/existing.jpg", new File(["original"], "original.png", { type: "image/png" })])(
  "preserves loader-less image error behavior for %s",
  async (image) => {
    const props = { ...options(), image };
    const { result } = renderHook(useAvatarEditor, { initialProps: props });
    act(() => result.current.onError("Could not decode image"));
    expect(result.current.image).toBe(image);
    expect(result.current.loadFailed).toBe(false);
    expect(result.current.error).toBe("Could not decode image");
  },
);

it("tracks decoded crop readiness per session and clears it on null producers and source changes", async () => {
  const props = { ...options(), loadImage: async () => "/original.jpg" };
  const { result, rerender } = renderHook(useAvatarEditor, { initialProps: props });
  await waitFor(() => expect(result.current.image).toBe("/original.jpg"));
  expect(result.current.loading).toBe(true);
  expect(result.current.cropReady).toBe(false);
  const oldReady = result.current.onReady;
  const produce = async () => new Blob(["crop"], { type: "image/png" });
  act(() => oldReady(produce));
  expect(result.current.cropReady).toBe(true);
  expect(result.current.loading).toBe(false);
  act(() => oldReady(null));
  expect(result.current.cropReady).toBe(false);
  expect(result.current.loading).toBe(true);
  act(() => oldReady(produce));
  rerender({ ...props, subjectKey: "B" });
  expect(result.current.cropReady).toBe(false);
  act(() => oldReady(produce));
  expect(result.current.cropReady).toBe(false);
  expect(props.actions.uploadPhoto).not.toHaveBeenCalled();
});

it("ignores producer callbacks before the original URL is available", async () => {
  const pending = deferred<string>();
  const { result } = renderHook(useAvatarEditor, { initialProps: { ...options(), loadImage: () => pending.promise } });
  const earlyReady = result.current.onReady;
  const producer = async () => new Blob(["crop"], { type: "image/png" });
  act(() => earlyReady(producer));
  expect(result.current.cropReady).toBe(false);
  await act(async () => pending.resolve("/original.jpg"));
  expect(result.current.cropReady).toBe(false);
  act(() => earlyReady(producer));
  expect(result.current.cropReady).toBe(false);
  act(() => result.current.onReady(producer));
  expect(result.current.cropReady).toBe(true);
});
