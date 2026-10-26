import { useEffect } from "react";

import type { AvatarCropperProps } from "@playaos/ui";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { MemberAvatarEditor } from "./avatar-editor";
import { MemberPhotoUpload } from "./member-photo-upload";

const image = () => new File(["original"], "portrait.jpg", { type: "image/jpeg" });
const avatar = () => new Blob(["cropped"], { type: "image/jpeg" });
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function Cropper({ onReady, produce }: AvatarCropperProps & { produce: () => Promise<Blob> }) {
  useEffect(() => {
    onReady(produce);
    return () => onReady(null);
  }, [onReady, produce]);
  return <canvas aria-label="Photo crop preview" />;
}
const renderCropper =
  (produce: () => Promise<Blob> = async () => avatar()) =>
  (props: AvatarCropperProps) => <Cropper {...props} produce={produce} />;

it("uploads cropped bytes and preserves the exact original only for a new file", async () => {
  const file = image();
  const blob = avatar();
  const uploadPhoto = vi.fn().mockResolvedValue({ url: "/saved.jpg" });
  const onSave = vi.fn();
  const onClose = vi.fn();
  const { rerender } = render(
    <MemberAvatarEditor
      open
      image={file}
      actions={{ uploadPhoto }}
      onSave={onSave}
      onClose={onClose}
      renderCropper={renderCropper(async () => blob)}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith("/saved.jpg"));
  expect(uploadPhoto).toHaveBeenCalledWith(blob, file);
  expect(onClose).toHaveBeenCalledOnce();
  rerender(
    <MemberAvatarEditor
      open
      image="/existing.jpg"
      actions={{ uploadPhoto }}
      onSave={onSave}
      onClose={onClose}
      renderCropper={renderCropper(async () => blob)}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(uploadPhoto).toHaveBeenCalledTimes(2));
  expect(uploadPhoto).toHaveBeenLastCalledWith(blob, undefined);
});

it("keeps the source and permits retry after a failed upload without reporting success", async () => {
  const uploadPhoto = vi
    .fn()
    .mockRejectedValueOnce(new Error("Storage unavailable"))
    .mockResolvedValue({ url: "/saved.jpg" });
  const onSave = vi.fn();
  render(
    <MemberAvatarEditor
      open
      image={image()}
      actions={{ uploadPhoto }}
      onSave={onSave}
      onClose={vi.fn()}
      renderCropper={renderCropper()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Storage unavailable"));
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Save Photo" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith("/saved.jpg"));
});

it("rejects unsupported/oversized originals before rendering a cropper and oversized crops before upload", async () => {
  const uploadPhoto = vi.fn();
  const cropper = vi.fn(renderCropper());
  const { rerender } = render(
    <MemberAvatarEditor
      open
      image={new File(["gif"], "image.gif", { type: "image/gif" })}
      actions={{ uploadPhoto }}
      onSave={vi.fn()}
      onClose={vi.fn()}
      renderCropper={cropper}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("JPEG, PNG, or WebP");
  expect(cropper).not.toHaveBeenCalled();
  const tooLarge = image();
  Object.defineProperty(tooLarge, "size", { value: 16 * 1024 * 1024 });
  rerender(
    <MemberAvatarEditor
      open
      image={tooLarge}
      actions={{ uploadPhoto }}
      onSave={vi.fn()}
      onClose={vi.fn()}
      renderCropper={cropper}
    />,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("15 MB");
  const bigCrop = avatar();
  Object.defineProperty(bigCrop, "size", { value: 6 * 1024 * 1024 });
  rerender(
    <MemberAvatarEditor
      open
      image={image()}
      actions={{ uploadPhoto }}
      onSave={vi.fn()}
      onClose={vi.fn()}
      renderCropper={renderCropper(async () => bigCrop)}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("5 MB"));
  expect(uploadPhoto).not.toHaveBeenCalled();
});

it("reports crop failures and leaves upload untouched", async () => {
  const uploadPhoto = vi.fn();
  render(
    <MemberAvatarEditor
      open
      image={image()}
      actions={{ uploadPhoto }}
      onSave={vi.fn()}
      onClose={vi.fn()}
      renderCropper={renderCropper(async () => {
        throw new Error("Image could not be processed");
      })}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Image could not be processed"));
  expect(uploadPhoto).not.toHaveBeenCalled();
});

it("ignores a stale crop before any upload when the subject changes", async () => {
  const crop = deferred<Blob>();
  const uploadPhoto = vi.fn();
  const onSave = vi.fn();
  const props = {
    open: true,
    image: image(),
    actions: { uploadPhoto },
    onSave,
    onClose: vi.fn(),
    renderCropper: renderCropper(() => crop.promise),
  };
  const { rerender } = render(<MemberAvatarEditor {...props} subjectKey="first" />);
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  rerender(<MemberAvatarEditor {...props} subjectKey="second" />);
  await act(async () => crop.resolve(avatar()));
  expect(uploadPhoto).not.toHaveBeenCalled();
  expect(onSave).not.toHaveBeenCalled();
});

it("ignores an upload completion after the editor closes", async () => {
  const upload = deferred<{ url: string }>();
  const uploadPhoto = vi.fn(() => upload.promise);
  const onSave = vi.fn();
  const props = { image: image(), actions: { uploadPhoto }, onSave, onClose: vi.fn(), renderCropper: renderCropper() };
  const { rerender } = render(<MemberAvatarEditor {...props} open />);
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(uploadPhoto).toHaveBeenCalledOnce());
  rerender(<MemberAvatarEditor {...props} open={false} />);
  await act(async () => upload.resolve({ url: "/old-subject.jpg" }));
  expect(onSave).not.toHaveBeenCalled();
});

it("serializes saves and blocks Escape/backdrop dismissal while saving", async () => {
  const upload = deferred<{ url: string }>();
  const uploadPhoto = vi.fn(() => upload.promise);
  const onClose = vi.fn();
  render(
    <MemberAvatarEditor
      open
      image={image()}
      actions={{ uploadPhoto }}
      onSave={vi.fn()}
      onClose={onClose}
      renderCropper={renderCropper()}
    />,
  );
  const save = screen.getByRole("button", { name: "Save Photo" });
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(uploadPhoto).toHaveBeenCalledOnce());
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("slider", { name: "Zoom" })).toBeDisabled();
  await act(async () => upload.resolve({ url: "/saved.jpg" }));
  expect(onClose).toHaveBeenCalledOnce();
});

it("labels the dialog, traps Tab, closes with Escape and restores the original trigger", async () => {
  const trigger = document.createElement("button");
  trigger.textContent = "Edit avatar";
  document.body.append(trigger);
  trigger.focus();
  const props = {
    image: image(),
    actions: { uploadPhoto: vi.fn() },
    onSave: vi.fn(),
    onClose: vi.fn(),
    renderCropper: renderCropper(),
  };
  const { rerender } = render(<MemberAvatarEditor {...props} open />);
  expect(screen.getByRole("dialog", { name: "Edit Photo" })).toBeDefined();
  const slider = screen.getByRole("slider", { name: "Zoom" });
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  await waitFor(() => expect(slider).toBeEnabled());
  slider.focus();
  fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
  expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
  fireEvent.keyDown(document, { key: "Tab" });
  expect(slider).toHaveFocus();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(props.onClose).toHaveBeenCalledOnce();
  rerender(<MemberAvatarEditor {...props} open={false} />);
  expect(trigger).toHaveFocus();
  trigger.remove();
});

it("does not replace the displayed photo until upload succeeds and falls back after image errors", async () => {
  const upload = deferred<{ url: string }>();
  const uploadPhoto = vi.fn(() => upload.promise);
  render(
    <MemberPhotoUpload
      name="Sam Member"
      subjectKey="sam"
      currentPhotoUrl="/old.jpg"
      gravatarUrl="/gravatar.jpg"
      actions={{ uploadPhoto }}
      renderCropper={renderCropper()}
    />,
  );
  fireEvent.change(screen.getByLabelText("Choose profile photo"), { target: { files: [image()] } });
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(uploadPhoto).toHaveBeenCalledOnce());
  expect(screen.getByRole("img", { name: "Sam Member" })).toHaveAttribute("src", "/old.jpg");
  await act(async () => upload.resolve({ url: "/saved.jpg" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  const updated = screen.getByRole("img", { name: "Sam Member" });
  expect(updated).toHaveAttribute("src", "/saved.jpg");
  fireEvent.error(updated);
  const fallback = screen.getByRole("img", { name: "Sam Member" });
  expect(fallback).toHaveAttribute("src", "/gravatar.jpg");
  fireEvent.error(fallback);
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByText("SM")).toBeDefined();
});

it("loads the original before cropping, retries reads without fallback, and omits original upload bytes", async () => {
  const loadOriginalPhoto = vi
    .fn()
    .mockRejectedValueOnce(new Error("private storage details"))
    .mockResolvedValue("/signed-original.jpg");
  const uploadPhoto = vi.fn().mockResolvedValue({ url: "/saved-avatar.jpg" });
  const cropper = vi.fn(renderCropper());
  render(
    <MemberPhotoUpload
      currentPhotoUrl="/avatar.jpg"
      name="Member"
      actions={{ uploadPhoto }}
      loadOriginalPhoto={loadOriginalPhoto}
      renderCropper={cropper}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Edit photo" }));
  expect(screen.getByRole("status")).toHaveTextContent("Loading original photo");
  expect(cropper).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Save Photo" })).toBeDisabled();
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Could not load the original photo"));
  expect(screen.queryByText("private storage details")).toBeNull();
  expect(cropper).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading photo" }));
  await waitFor(() => expect(screen.getByLabelText("Photo crop preview")).toBeDefined());
  expect(cropper.mock.calls.at(-1)?.[0].image).toBe("/signed-original.jpg");
  await waitFor(() => expect(screen.getByRole("button", { name: "Save Photo" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(uploadPhoto).toHaveBeenCalledOnce());
  expect(uploadPhoto.mock.calls[0]?.[1]).toBeUndefined();
  expect(loadOriginalPhoto).toHaveBeenCalledTimes(2);
});

it("allows cancel while loading and ignores the late original without reopening", async () => {
  const pending = deferred<string>();
  const cropper = vi.fn(renderCropper());
  render(
    <MemberPhotoUpload
      currentPhotoUrl="/avatar.jpg"
      name="Member"
      actions={{ uploadPhoto: vi.fn() }}
      loadOriginalPhoto={() => pending.promise}
      renderCropper={cropper}
    />,
  );
  const edit = screen.getByRole("button", { name: "Edit photo" });
  edit.focus();
  fireEvent.click(edit);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await act(async () => pending.resolve("/late.jpg"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(cropper).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(edit);
});

it("discards a pending original when the same member receives a new canonical photo", async () => {
  const pending = deferred<string>();
  const cropper = vi.fn(renderCropper());
  const props = {
    subjectKey: "member",
    name: "Member",
    currentPhotoUrl: "/before.jpg",
    actions: { uploadPhoto: vi.fn() },
    loadOriginalPhoto: () => pending.promise,
    renderCropper: cropper,
  };
  const { rerender } = render(<MemberPhotoUpload {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit photo" }));
  expect(screen.getByRole("status")).toBeDefined();
  rerender(<MemberPhotoUpload {...props} currentPhotoUrl="/canonical-new.jpg" />);
  await act(async () => pending.resolve("/stale-original.jpg"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(cropper).not.toHaveBeenCalled();
  expect(screen.getByRole("img")).toHaveAttribute("src", "/canonical-new.jpg");
  expect(props.actions.uploadPhoto).not.toHaveBeenCalled();
});

it("retries a failed signed image download with a fresh URL before permitting an avatar-only recrop", async () => {
  const loadImage = vi.fn().mockResolvedValueOnce("/expired-original.jpg").mockResolvedValue("/fresh-original.jpg");
  const uploadPhoto = vi.fn().mockResolvedValue({ url: "/saved.jpg" });
  const cropper = vi.fn(renderCropper());
  render(
    <MemberAvatarEditor
      open
      image="/avatar.jpg"
      loadImage={loadImage}
      actions={{ uploadPhoto }}
      onSave={vi.fn()}
      onClose={vi.fn()}
      renderCropper={cropper}
    />,
  );
  await waitFor(() => expect(screen.getByLabelText("Photo crop preview")).toBeDefined());
  const stale = cropper.mock.calls.at(-1)?.[0];
  act(() => stale?.onError("private storage failure"));
  expect(screen.getByRole("button", { name: "Save Photo" })).toBeDisabled();
  expect(screen.getByRole("slider", { name: "Zoom" })).toBeDisabled();
  expect(screen.queryByLabelText("Photo crop preview")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("Could not load the original photo");
  fireEvent.click(screen.getByRole("button", { name: "Retry loading photo" }));
  await waitFor(() => expect(cropper.mock.calls.at(-1)?.[0].image).toBe("/fresh-original.jpg"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Save Photo" })).toBeEnabled());
  act(() =>
    stale?.onReady(async () => {
      throw new Error("stale crop must not run");
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(uploadPhoto).toHaveBeenCalledOnce());
  expect(uploadPhoto.mock.calls[0]?.[1]).toBeUndefined();
  expect(loadImage).toHaveBeenCalledTimes(2);
});

it("keeps healthy originals visibly loading until the current cropper supplies decoded pixels", async () => {
  const loadImage = vi.fn().mockResolvedValue("/slow-original.jpg");
  const uploadPhoto = vi
    .fn()
    .mockRejectedValueOnce(new Error("Upload unavailable"))
    .mockResolvedValue({ url: "/saved.jpg" });
  const cropper = vi.fn((props: AvatarCropperProps) => <span>{String(props.image)}</span>);
  render(
    <MemberAvatarEditor
      open
      image="/avatar.jpg"
      loadImage={loadImage}
      actions={{ uploadPhoto }}
      onSave={vi.fn()}
      onClose={vi.fn()}
      renderCropper={cropper}
    />,
  );
  await waitFor(() => expect(screen.getByText("/slow-original.jpg")).toBeDefined());
  expect(screen.getByRole("status")).toHaveTextContent("Loading original photo");
  const save = screen.getByRole("button", { name: "Save Photo" });
  expect(save).toBeDisabled();
  expect(screen.getByRole("slider", { name: "Zoom" })).toBeDisabled();
  fireEvent.click(save);
  expect(uploadPhoto).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
  const producer = async () => avatar();
  act(() => cropper.mock.calls.at(-1)?.[0].onReady(producer));
  expect(save).toBeEnabled();
  expect(screen.queryByRole("status")).toBeNull();
  act(() => cropper.mock.calls.at(-1)?.[0].onReady(null));
  expect(save).toBeDisabled();
  act(() => cropper.mock.calls.at(-1)?.[0].onReady(producer));
  fireEvent.click(save);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Upload unavailable"));
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() => expect(uploadPhoto).toHaveBeenCalledTimes(2));
  expect(loadImage).toHaveBeenCalledOnce();
});
