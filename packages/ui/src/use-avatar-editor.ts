"use client";

import { type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

export interface AvatarCropperProps {
  image: File | string;
  zoom: number;
  onReady: (getCroppedBlob: (() => Promise<Blob>) | null) => void;
  onError: (message?: string) => void;
}
export interface AvatarUploadActions {
  uploadPhoto: (avatar: Blob, original?: File) => Promise<{ url: string }>;
}
export interface AvatarEditorOptions {
  open: boolean;
  image?: File | string | null;
  subjectKey?: string;
  actions: AvatarUploadActions;
  onSave: (url: string) => void;
  onClose: () => void;
}
export type AvatarCropperRenderer = (props: AvatarCropperProps) => ReactNode;

/** Client feedback only; the authenticated upload endpoint remains authoritative. */
export function validateMemberPhoto(file: Blob, original = false): string | null {
  if (!file.size) return "No file selected";
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return "Choose a JPEG, PNG, or WebP image.";
  if (file.size > (original ? 15 : 5) * 1024 * 1024) {
    return original ? "Original photo must be 15 MB or smaller." : "Cropped photo must be 5 MB or smaller.";
  }
  return null;
}

export function useAvatarEditor({ open, image, subjectKey, actions, onSave, onClose }: AvatarEditorOptions) {
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const session = useMemo(() => ({ open, image, subjectKey }), [open, image, subjectKey]);
  const activeSession = useRef<object | null>(null);
  const crop = useRef<(() => Promise<Blob>) | null>(null);
  const busy = useRef(false);

  useLayoutEffect(() => {
    activeSession.current = session;
    crop.current = null;
    busy.current = false;
    setZoom(1);
    setSaving(false);
    setError(null);
    return () => {
      activeSession.current = null;
      crop.current = null;
      busy.current = false;
    };
  }, [session]);

  const onReady = useCallback(
    (producer: (() => Promise<Blob>) | null) => {
      if (activeSession.current === session) crop.current = producer;
    },
    [session],
  );
  const onError = useCallback(
    (message = "Could not load the image. Please choose another photo.") => {
      if (activeSession.current !== session) return;
      crop.current = null;
      setError(message);
    },
    [session],
  );

  function dismiss() {
    if (!busy.current) onClose();
  }

  async function save() {
    if (!open || !image || busy.current) return;
    const sourceError = image instanceof File ? validateMemberPhoto(image, true) : null;
    if (sourceError) {
      setError(sourceError);
      return;
    }
    const producer = crop.current;
    if (!producer) {
      setError("Editor is not ready. Please close and reopen to try again.");
      return;
    }
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const blob = await producer();
      if (activeSession.current !== session) return;
      const validationError = validateMemberPhoto(blob);
      if (validationError) throw new Error(validationError);
      const result = await actions.uploadPhoto(blob, image instanceof File ? image : undefined);
      if (activeSession.current !== session) return;
      onSave(result.url);
      onClose();
    } catch (cause) {
      if (activeSession.current === session) {
        setError(cause instanceof Error ? cause.message : "Upload failed. Please try again.");
      }
    } finally {
      if (activeSession.current === session) {
        busy.current = false;
        setSaving(false);
      }
    }
  }

  return { zoom, setZoom, saving, error, onReady, onError, dismiss, save };
}
