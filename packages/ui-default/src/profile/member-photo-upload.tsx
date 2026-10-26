"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import { type AvatarCropperRenderer, type AvatarUploadActions, validateMemberPhoto } from "@playaos/ui";
import { Camera, Pencil } from "lucide-react";

import { MemberAvatarEditor } from "./avatar-editor.js";

export interface MemberPhotoUploadProps {
  currentPhotoUrl?: string | null;
  gravatarUrl?: string | null;
  name: string | null;
  subjectKey?: string;
  actions: AvatarUploadActions;
  loadOriginalPhoto?: () => Promise<string>;
  renderCropper: AvatarCropperRenderer;
  renderImage?: (url: string, name: string, onError: () => void) => ReactNode;
  copy?: Partial<{ edit: string; change: string; upload: string; help: ReactNode; file: string }>;
}

export function MemberPhotoUpload({
  currentPhotoUrl,
  gravatarUrl,
  name,
  subjectKey,
  actions,
  loadOriginalPhoto,
  renderCropper,
  renderImage,
  copy: overrides,
}: MemberPhotoUploadProps) {
  const [photoUrl, setPhotoUrl] = useState(currentPhotoUrl);
  const [editorImage, setEditorImage] = useState<File | string | null>(null);
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const copy = {
    edit: "Edit photo",
    change: "Change Photo",
    upload: "Upload Photo",
    help: "Used in camp directory",
    file: "Choose profile photo",
    ...overrides,
  };
  useEffect(() => {
    setPhotoUrl(currentPhotoUrl);
    setFailedUrls([]);
  }, [currentPhotoUrl]);
  const previousOwner = useRef(subjectKey);
  const previousPhoto = useRef(currentPhotoUrl);
  useLayoutEffect(() => {
    if (previousOwner.current === subjectKey && previousPhoto.current === currentPhotoUrl) return;
    previousOwner.current = subjectKey;
    previousPhoto.current = currentPhotoUrl;
    setPhotoUrl(currentPhotoUrl);
    setEditorImage(null);
    setOpen(false);
    setError(null);
    setFailedUrls([]);
  }, [subjectKey, currentPhotoUrl]);
  const displayUrl = [photoUrl, gravatarUrl].find((url) => url && !failedUrls.includes(url));
  const imageFailed = () => {
    if (displayUrl) setFailedUrls((previous) => [...previous, displayUrl]);
  };
  const initials = (name ?? "")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .toUpperCase();

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative">
        <div className="avatar">
          <div className="relative w-24 rounded-full">
            {displayUrl ? (
              (renderImage?.(displayUrl, name ?? "", imageFailed) ?? (
                // biome-ignore lint/performance/noImgElement: Hosts may inject an optimized renderer; this fallback is framework-independent.
                <img
                  src={displayUrl}
                  alt={name ?? ""}
                  onError={imageFailed}
                  className="h-24 w-24 rounded-full object-cover"
                />
              ))
            ) : (
              <div className="flex h-24 w-full items-center justify-center bg-base-200 text-2xl">{initials}</div>
            )}
          </div>
        </div>
        {photoUrl && (
          <button
            type="button"
            className="btn btn-circle btn-xs absolute right-0 bottom-0"
            aria-label={copy.edit}
            onClick={(event) => {
              trigger.current = event.currentTarget;
              setEditorImage(photoUrl ?? null);
              setOpen(true);
            }}
          >
            <Pencil aria-hidden="true" className="h-3 w-3" />
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label={copy.file}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          const validationError = validateMemberPhoto(file, true);
          setError(validationError);
          if (validationError) return;
          setEditorImage(file);
          setOpen(true);
        }}
      />
      <button
        type="button"
        className="btn btn-outline btn-sm"
        onClick={(event) => {
          trigger.current = event.currentTarget;
          input.current?.click();
        }}
      >
        <Camera aria-hidden="true" className="mr-2 h-4 w-4" />
        {photoUrl ? copy.change : copy.upload}
      </button>
      <p className="text-center text-base-content/60 text-xs">{copy.help}</p>
      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}
      <MemberAvatarEditor
        open={open}
        image={editorImage}
        subjectKey={subjectKey}
        actions={actions}
        loadImage={typeof editorImage === "string" ? loadOriginalPhoto : undefined}
        renderCropper={renderCropper}
        focusFallback={() => trigger.current}
        onSave={(url) => {
          setPhotoUrl(url);
          setFailedUrls([]);
        }}
        onClose={() => {
          setOpen(false);
          setEditorImage(null);
        }}
      />
    </div>
  );
}
