"use client";

import { useRef, useState } from "react";

import Image from "next/image";

import { Camera, Pencil } from "lucide-react";

import { AvatarEditorModal } from "@/components/member/avatar-editor-modal";
import type { Result } from "@/lib/errors/result";

export interface PhotoUploadActions {
  uploadPhoto: (formData: FormData) => Promise<Result<{ url: string }>>;
}

interface PhotoUploadProps {
  currentPhotoUrl?: string | null;
  gravatarUrl?: string | null;
  name: string | null;
  actions: PhotoUploadActions;
}

export function PhotoUpload({ currentPhotoUrl, gravatarUrl, name, actions }: PhotoUploadProps) {
  const [photoUrl, setPhotoUrl] = useState(currentPhotoUrl);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const initials = (name ?? "")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase();

  // Use uploaded photo, then gravatar, then initials
  const displayUrl = photoUrl || gravatarUrl;

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset input so selecting the same file again triggers onChange
    e.target.value = "";
    setPendingFile(file);
    setModalOpen(true);
  }

  function handleEditExisting() {
    setPendingFile(null);
    setModalOpen(true);
  }

  function handleSave(url: string) {
    setPhotoUrl(url);
    setModalOpen(false);
  }

  function handleClose() {
    setModalOpen(false);
    setPendingFile(null);
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative">
        <div className="avatar">
          <div className="relative w-24 rounded-full">
            {displayUrl ? (
              <Image src={displayUrl} alt={name ?? ""} fill className="rounded-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-base-200 text-2xl">{initials}</div>
            )}
          </div>
        </div>

        {photoUrl && (
          <button
            type="button"
            className="btn btn-circle btn-xs absolute right-0 bottom-0"
            onClick={handleEditExisting}
            aria-label="Edit photo"
          >
            <Pencil className="h-3 w-3" />
          </button>
        )}
      </div>

      <input ref={inputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" />

      <button type="button" className="btn btn-outline btn-sm" onClick={() => inputRef.current?.click()}>
        <Camera className="mr-2 h-4 w-4" />
        {photoUrl ? "Change Photo" : "Upload Photo"}
      </button>

      <p className="text-center text-base-content/60 text-xs">
        Playa photo preferred
        <br />
        Used in camp directory
      </p>

      <AvatarEditorModal
        open={modalOpen}
        onClose={handleClose}
        onSave={handleSave}
        initialImage={pendingFile ?? photoUrl ?? undefined}
        actions={actions}
      />
    </div>
  );
}
