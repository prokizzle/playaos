"use client";

import { useEffect, useRef, useState } from "react";

import ReactAvatarEditor from "react-avatar-editor";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

interface AvatarEditorModalActions {
  uploadPhoto: (formData: FormData) => Promise<Result<{ url: string }>>;
}

interface AvatarEditorModalProps {
  open: boolean;
  onClose: () => void;
  onSave: (url: string) => void;
  initialImage?: File | string | null;
  actions: AvatarEditorModalActions;
}

export function AvatarEditorModal({ open, onClose, onSave, initialImage, actions }: AvatarEditorModalProps) {
  const editorRef = useRef<ReactAvatarEditor>(null);
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset state when image changes
  useEffect(() => {
    if (open) {
      setZoom(1);
      setError(null);
    }
  }, [open, initialImage]);

  if (!open || !initialImage) {
    return null;
  }

  function handleSave() {
    const canvas = editorRef.current?.getImageScaledToCanvas();
    if (!canvas) {
      setError("Editor is not ready. Please close and reopen to try again.");
      return;
    }

    setSaving(true);
    setError(null);

    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          setError("Failed to process image. Please try again.");
          setSaving(false);
          return;
        }
        try {
          const formData = new FormData();
          formData.append("photo", blob, "avatar.jpg");
          // Only send the original when we actually have one in memory (first
          // upload from disk). If the user is re-cropping an existing avatar,
          // initialImage is a URL string and we have nothing original to send.
          if (initialImage instanceof File) {
            formData.append("originalPhoto", initialImage, initialImage.name || "original");
          }
          const result = await actions.uploadPhoto(formData);
          if (!result.success) {
            setError(result.error);
          } else {
            onSave(result.data.url);
            onClose();
          }
        } catch (err) {
          logError(err, { action: "AvatarEditorModal.uploadPhoto" });
          setError("Upload failed. Please try again.");
        } finally {
          setSaving(false);
        }
      },
      "image/jpeg",
      0.92,
    );
  }

  return (
    <dialog open aria-modal="true" aria-labelledby="avatar-editor-title" className="modal modal-open">
      <div className="modal-box flex flex-col items-center gap-4">
        <h3 id="avatar-editor-title" className="font-bold text-lg">
          Edit Photo
        </h3>

        <ReactAvatarEditor
          ref={editorRef}
          image={initialImage}
          width={280}
          height={280}
          border={20}
          borderRadius={140}
          scale={zoom}
          color={[0, 0, 0, 0.4]}
          crossOrigin="anonymous"
        />

        <div className="w-full">
          <label htmlFor="avatar-zoom" className="label">
            <span className="label-text">Zoom</span>
          </label>
          <input
            id="avatar-zoom"
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="range range-sm w-full"
          />
        </div>

        {error && <p className="text-error text-sm">{error}</p>}

        <div className="modal-action w-full justify-center gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? (
              <>
                <span className="loading loading-spinner loading-xs" aria-hidden="true" />
                <span className="sr-only">Saving…</span>
              </>
            ) : (
              "Save Photo"
            )}
          </button>
        </div>
      </div>
      <button type="button" className="modal-backdrop" aria-label="Close" onClick={onClose} />
    </dialog>
  );
}
