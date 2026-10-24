"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { AvatarCropperProps, AvatarUploadActions } from "@playaos/ui";
import ReactAvatarEditor from "react-avatar-editor";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

export interface WafflecampAvatarActions {
  uploadPhoto: (formData: FormData) => Promise<Result<{ url: string }>>;
}

// Wafflecamp's existing Server Action accepts 4 MiB, including React/multipart
// framing. Reserve 512 KiB for that overhead; direct-upload hosts keep the API's
// independent 15 MiB original / 5 MiB avatar limits in the shared components.
const MAX_SERVER_ACTION_PHOTO_BYTES = 3.5 * 1024 * 1024;

export function avatarUploadActions(actions: WafflecampAvatarActions): AvatarUploadActions {
  return {
    async uploadPhoto(avatar, original) {
      if (avatar.size + (original?.size ?? 0) > MAX_SERVER_ACTION_PHOTO_BYTES) {
        throw new Error(
          "Please choose a smaller photo. This website supports up to 3.5 MB including the cropped copy.",
        );
      }
      const data = new FormData();
      data.append("photo", avatar, "avatar.jpg");
      if (original) data.append("originalPhoto", original, original.name || "original");
      let result: Result<{ url: string }>;
      try {
        result = await actions.uploadPhoto(data);
      } catch (cause) {
        logError(cause, { action: "AvatarEditorModal.uploadPhoto" });
        throw new Error("Upload failed. Please try again.");
      }
      if (!result.success) throw new Error(result.error);
      return result.data;
    },
  };
}

function AvatarCropper({ image, zoom, onReady, onError }: AvatarCropperProps) {
  const editor = useRef<ReactAvatarEditor>(null);
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(280);
  useLayoutEffect(() => {
    const measure = () => {
      const width = container.current?.getBoundingClientRect().width ?? 0;
      if (width > 0) setSize(Math.max(1, Math.min(280, Math.floor(width) - 40)));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (container.current) observer?.observe(container.current);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  useEffect(() => () => onReady(null), [onReady]);
  return (
    <div ref={container} className="flex w-full justify-center">
      <ReactAvatarEditor
        ref={editor}
        image={image}
        width={size}
        height={size}
        border={20}
        borderRadius={size / 2}
        scale={zoom}
        color={[0, 0, 0, 0.4]}
        crossOrigin="anonymous"
        onLoadFailure={() => onError()}
        onImageReady={() => {
          onReady(
            () =>
              new Promise<Blob>((resolve, reject) => {
                try {
                  const canvas = editor.current?.getImageScaledToCanvas();
                  if (!canvas) {
                    reject(new Error("Editor is not ready. Please close and reopen to try again."));
                    return;
                  }
                  canvas.toBlob(
                    (blob) => {
                      if (blob) resolve(blob);
                      else reject(new Error("Failed to process image. Please try again."));
                    },
                    "image/jpeg",
                    0.92,
                  );
                } catch (cause) {
                  logError(cause, { action: "AvatarEditorModal.cropPhoto" });
                  reject(new Error("Failed to process image. Please try again."));
                }
              }),
          );
        }}
      />
    </div>
  );
}

export function renderWafflecampAvatarCropper(props: AvatarCropperProps) {
  return <AvatarCropper {...props} />;
}
