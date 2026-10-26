import type { Result } from "@playa-os/portal-infra/errors/result";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AdminMemberPhotoUpload } from "./admin-member-photo-upload";

vi.mock("@playa-os/portal-ui/ui/avatar", () => ({
  Avatar: ({ name, photoUrl }: { name: string; photoUrl: string }) => (
    <span role="img" aria-label={name} data-photo-url={photoUrl} />
  ),
}));
const createUpload = vi.fn();
const savePhoto = vi.fn();
const request = vi.fn();
const actions = { createUpload, savePhoto };
function view(memberId = "member-a", currentPhotoUrl = "/old.jpg") {
  return (
    <AdminMemberPhotoUpload memberId={memberId} currentPhotoUrl={currentPhotoUrl} name="Member" actions={actions} />
  );
}
function choose(file = new File(["pixels"], "portrait.jpg", { type: "image/jpeg" })) {
  fireEvent.change(screen.getByLabelText("Choose member photo"), { target: { files: [file] } });
  return file;
}
function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error("Uninitialized");
  };
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  createUpload
    .mockReset()
    .mockResolvedValue({ success: true, data: { uploadUrl: "https://storage.test/upload", key: "member-a/new.jpg" } });
  savePhoto.mockReset().mockResolvedValue({ success: true, data: { url: "/new.jpg" } });
  request.mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([
  new File(["bad"], "bad.gif", { type: "image/gif" }),
  new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.jpg", { type: "image/jpeg" }),
  new File([], "empty.jpg", { type: "image/jpeg" }),
])("rejects invalid files before requesting storage access", async (file) => {
  render(view());
  choose(file);
  expect(await screen.findByRole("alert")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Retry upload" })).toBeNull();
  expect(screen.queryByText(/^Selected:/)).toBeNull();
  expect(screen.getByRole("button", { name: "Replace photo" })).not.toBeDisabled();
  expect(createUpload).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  expect(savePhoto).not.toHaveBeenCalled();
  expect(screen.getByRole("img")).toHaveAttribute("data-photo-url", "/old.jpg");
});
it("PUTs the validated file before committing only its key and changes the image only after acknowledgement", async () => {
  const put = deferred<{ ok: boolean }>();
  request.mockReturnValue(put.promise);
  const save = deferred<Result<{ url: string }>>();
  savePhoto.mockReturnValue(save.promise);
  render(view());
  const file = choose();
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  expect(createUpload).toHaveBeenCalledWith("image/jpeg");
  expect(request).toHaveBeenCalledWith("https://storage.test/upload", {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: file,
  });
  expect(savePhoto).not.toHaveBeenCalled();
  expect(screen.getByRole("img")).toHaveAttribute("data-photo-url", "/old.jpg");
  expect(screen.getByLabelText("Choose member photo")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Replace photo" })).toBeDisabled();
  await act(async () => put.resolve({ ok: true }));
  await waitFor(() => expect(savePhoto).toHaveBeenCalledWith("member-a/new.jpg"));
  expect(savePhoto.mock.calls[0]).toEqual(["member-a/new.jpg"]); // No original replacement or caller-selected profile.
  expect(screen.getByRole("img")).toHaveAttribute("data-photo-url", "/old.jpg");
  expect(screen.queryByText("Photo saved.")).toBeNull();
  await act(async () => save.resolve({ success: true, data: { url: "/new.jpg" } }));
  expect(await screen.findByText("Photo saved.")).toBeDefined();
  expect(screen.getByRole("img")).toHaveAttribute("data-photo-url", "/new.jpg");
  expect((screen.getByLabelText("Choose member photo") as HTMLInputElement).value).toBe("");
});
it("retains a successfully uploaded key and selected file for save-only retry", async () => {
  savePhoto.mockResolvedValueOnce({ success: false, error: "Save unavailable", code: "DATABASE" });
  render(view());
  choose();
  await screen.findByRole("button", { name: "Retry saving" });
  expect(screen.getByText("Selected: portrait.jpg")).toBeDefined();
  expect(screen.getByRole("img")).toHaveAttribute("data-photo-url", "/old.jpg");
  fireEvent.click(screen.getByRole("button", { name: "Retry saving" }));
  await screen.findByText("Photo saved.");
  expect(request).toHaveBeenCalledTimes(1);
  expect(createUpload).toHaveBeenCalledTimes(1);
  expect(savePhoto.mock.calls).toEqual([["member-a/new.jpg"], ["member-a/new.jpg"]]);
});
it("retains the uploaded key after an uncertain commit rejection without leaking error details", async () => {
  savePhoto.mockRejectedValueOnce(new Error("secret signed URL or upstream details"));
  render(view());
  choose();
  expect(await screen.findByRole("alert")).toHaveTextContent("Unable to save the photo. Please try again.");
  expect(screen.queryByText(/secret signed/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry saving" }));
  await screen.findByText("Photo saved.");
  expect(request).toHaveBeenCalledTimes(1);
});
it("does not commit or acknowledge a failed PUT and permits a fresh upload retry", async () => {
  request.mockResolvedValueOnce({ ok: false });
  render(view());
  choose();
  await screen.findByRole("button", { name: "Retry upload" });
  expect(savePhoto).not.toHaveBeenCalled();
  expect(screen.getByRole("img")).toHaveAttribute("data-photo-url", "/old.jpg");
  fireEvent.click(screen.getByRole("button", { name: "Retry upload" }));
  await screen.findByText("Photo saved.");
  expect(request).toHaveBeenCalledTimes(2);
});
it("handles a rejected upload grant without sending bytes or falsely updating the image", async () => {
  createUpload.mockResolvedValue({ success: false, error: "Not allowed", code: "FORBIDDEN" });
  render(view());
  choose();
  await screen.findByText("Not allowed");
  expect(request).not.toHaveBeenCalled();
  expect(savePhoto).not.toHaveBeenCalled();
  expect(screen.queryByText("Photo saved.")).toBeNull();
  expect(screen.getByText("Selected: portrait.jpg")).toBeDefined();
});
it("uses a synchronous lock for duplicate file events in the same act", async () => {
  const grant = deferred<Result<{ uploadUrl: string; key: string }>>();
  createUpload.mockReturnValue(grant.promise);
  render(view());
  act(() => {
    choose();
    choose();
  });
  expect(createUpload).toHaveBeenCalledTimes(1);
  await act(async () =>
    grant.resolve({ success: true, data: { uploadUrl: "https://storage.test/upload", key: "member-a/new.jpg" } }),
  );
  await screen.findByText("Photo saved.");
  expect(request).toHaveBeenCalledTimes(1);
  expect(savePhoto).toHaveBeenCalledTimes(1);
});
it("ignores an obsolete grant across an A-B-A member transition", async () => {
  const grant = deferred<Result<{ uploadUrl: string; key: string }>>();
  createUpload.mockReturnValue(grant.promise);
  const { rerender } = render(view());
  choose();
  rerender(view("member-b", "/b.jpg"));
  rerender(view());
  await act(async () =>
    grant.resolve({ success: true, data: { uploadUrl: "https://storage.test/upload", key: "member-a/obsolete.jpg" } }),
  );
  expect(request).not.toHaveBeenCalled();
  expect(savePhoto).not.toHaveBeenCalled();
  expect(screen.getByRole("img")).toHaveAttribute("data-photo-url", "/old.jpg");
  expect(screen.queryByText("Photo saved.")).toBeNull();
});
it("ignores a pending commit when the source changes and does not overwrite the new source", async () => {
  const save = deferred<Result<{ url: string }>>();
  savePhoto.mockReturnValue(save.promise);
  const { rerender } = render(view());
  choose();
  await waitFor(() => expect(savePhoto).toHaveBeenCalledOnce());
  rerender(view("member-a", "/external.jpg"));
  await act(async () => save.resolve({ success: true, data: { url: "/obsolete.jpg" } }));
  expect(screen.getByRole("img")).toHaveAttribute("data-photo-url", "/external.jpg");
  expect(screen.queryByText("Photo saved.")).toBeNull();
});
it("does not continue to commit an uploaded image after unmount", async () => {
  const put = deferred<{ ok: boolean }>();
  request.mockReturnValue(put.promise);
  const { unmount } = render(view());
  choose();
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  unmount();
  await act(async () => put.resolve({ ok: true }));
  expect(savePhoto).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
});

it("preserves acknowledgement when the canonical image refreshes before the save action resolves", async () => {
  const save = deferred<Result<{ url: string }>>();
  savePhoto.mockReturnValue(save.promise);
  const { rerender } = render(view());
  choose();
  await waitFor(() => expect(savePhoto).toHaveBeenCalledOnce());
  rerender(view("member-a", "/new.jpg"));
  expect(screen.queryByText("Photo saved.")).toBeNull();
  await act(async () => save.resolve({ success: true, data: { url: "/new.jpg" } }));
  expect(await screen.findByText("Photo saved.")).toBeDefined();
  expect(screen.getByRole("img")).toHaveAttribute("data-photo-url", "/new.jpg");
});
it("preserves acknowledgement when canonical props refresh after the save acknowledgement", async () => {
  const { rerender } = render(view());
  choose();
  await screen.findByText("Photo saved.");
  rerender(view("member-a", "/new.jpg"));
  expect(screen.getByText("Photo saved.")).toBeDefined();
  rerender(view("member-a", "/external.jpg"));
  expect(screen.queryByText("Photo saved.")).toBeNull();
  rerender(view("member-a", "/new.jpg"));
  expect(screen.queryByText("Photo saved.")).toBeNull();
});
it("never accepts an old owner's acknowledgement even when the new owner has the matching URL", async () => {
  const save = deferred<Result<{ url: string }>>();
  savePhoto.mockReturnValue(save.promise);
  const { rerender } = render(view());
  choose();
  await waitFor(() => expect(savePhoto).toHaveBeenCalledOnce());
  rerender(view("member-b", "/new.jpg"));
  await act(async () => save.resolve({ success: true, data: { url: "/new.jpg" } }));
  expect(screen.queryByText("Photo saved.")).toBeNull();
  rerender(view("member-a", "/new.jpg"));
  expect(screen.queryByText("Photo saved.")).toBeNull();
});
it("does not resurrect an old receipt during a newer upload after canonical refresh", async () => {
  const firstSave = deferred<Result<{ url: string }>>();
  savePhoto.mockReturnValueOnce(firstSave.promise);
  const nextGrant = deferred<Result<{ uploadUrl: string; key: string }>>();
  const { rerender } = render(view());
  choose();
  await waitFor(() => expect(savePhoto).toHaveBeenCalledOnce());
  rerender(view("member-a", "/new.jpg"));
  createUpload.mockReturnValueOnce(nextGrant.promise);
  choose();
  expect(screen.getByText("Saving photo…")).toBeDefined();
  await act(async () => firstSave.resolve({ success: true, data: { url: "/new.jpg" } }));
  expect(screen.queryByText("Photo saved.")).toBeNull();
  expect(screen.getByRole("button", { name: "Replace photo" })).toBeDisabled();
  await act(async () =>
    nextGrant.resolve({
      success: true,
      data: { uploadUrl: "https://storage.test/second", key: "member-a/second.jpg" },
    }),
  );
  await screen.findByText("Photo saved.");
  expect(savePhoto).toHaveBeenCalledTimes(2);
});

it("clears an existing acknowledgement as soon as another attempt starts", async () => {
  render(view());
  choose();
  await screen.findByText("Photo saved.");
  const grant = deferred<Result<{ uploadUrl: string; key: string }>>();
  createUpload.mockReturnValueOnce(grant.promise);
  choose();
  expect(screen.queryByText("Photo saved.")).toBeNull();
  await act(async () => grant.resolve({ success: false, error: "Upload unavailable", code: "DATABASE" }));
  expect(await screen.findByText("Upload unavailable")).toBeDefined();
  expect(screen.queryByText("Photo saved.")).toBeNull();
});
