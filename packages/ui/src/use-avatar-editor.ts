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
  /** Overrides image with an asynchronously resolved source; failures never fall back to image. */
  loadImage?: () => Promise<string>;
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

export function useAvatarEditor({ open, image, subjectKey, loadImage, actions, onSave, onClose }: AvatarEditorOptions) {
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ session: object; image: string } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [readySession, setReadySession] = useState<object | null>(null);
  const loader = useRef(loadImage);
  loader.current = loadImage;
  const needsLoad = !!loadImage;
  const session = useMemo(
    () => ({ open, image, subjectKey, needsLoad, attempt }),
    [open, image, subjectKey, needsLoad, attempt],
  );
  const sourceImage = needsLoad ? (loaded?.session === session ? loaded.image : null) : image;
  const cropReady = open && !!sourceImage && readySession === session;
  const activeSession = useRef<object | null>(null);
  const crop = useRef<(() => Promise<Blob>) | null>(null);
  const busy = useRef(false);
  const sourceFailed = useRef(false);

  useLayoutEffect(() => {
    activeSession.current = session;
    crop.current = null;
    setReadySession(null);
    busy.current = false;
    sourceFailed.current = false;
    setZoom(1);
    setSaving(false);
    setError(null);
    setLoadFailed(false);
    const load = loader.current;
    if (open && load) {
      void Promise.resolve()
        .then(() => (activeSession.current === session ? load() : undefined))
        .then((url) => {
          if (activeSession.current !== session) return;
          if (!url?.trim()) throw new Error("Missing original");
          setLoaded({ session, image: url });
        })
        .catch(() => {
          if (activeSession.current !== session) return;
          sourceFailed.current = true;
          setLoadFailed(true);
          setError("Could not load the original photo. Please retry or choose a new photo.");
        });
    }
    return () => {
      activeSession.current = null;
      crop.current = null;
      busy.current = false;
    };
  }, [session, open]);

  const onReady = useCallback(
    (producer: (() => Promise<Blob>) | null) => {
      if (!open || !sourceImage || activeSession.current !== session || sourceFailed.current) return;
      crop.current = producer;
      setReadySession(producer ? session : null);
    },
    [session, open, sourceImage],
  );
  const onError = useCallback(
    (message = "Could not load the image. Please choose another photo.") => {
      if (activeSession.current !== session) return;
      crop.current = null;
      setReadySession(null);
      if (needsLoad) {
        sourceFailed.current = true;
        setLoaded(null);
        setLoadFailed(true);
        setError("Could not load the original photo. Please retry or choose a new photo.");
      } else {
        setError(message);
      }
    },
    [session, needsLoad],
  );

  function dismiss() {
    if (!busy.current) onClose();
  }

  async function save() {
    if (!open || !sourceImage || busy.current || sourceFailed.current) return;
    const sourceError = sourceImage instanceof File ? validateMemberPhoto(sourceImage, true) : null;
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
      if (activeSession.current !== session || sourceFailed.current) return;
      const validationError = validateMemberPhoto(blob);
      if (validationError) throw new Error(validationError);
      const result = await actions.uploadPhoto(blob, sourceImage instanceof File ? sourceImage : undefined);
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

  return {
    zoom,
    setZoom,
    saving,
    error,
    onReady,
    onError,
    dismiss,
    save,
    image: sourceImage,
    cropReady,
    loading: open && needsLoad && !cropReady && !loadFailed,
    loadFailed,
    retryLoad: () => {
      if (!busy.current && loadFailed) setAttempt((value) => value + 1);
    },
  };
}
