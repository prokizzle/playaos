"use client";

import { useRef, useState } from "react";

import Image from "next/image";

import { Button } from "@playaos/ui-kit";
import { Camera, Loader2 } from "lucide-react";

import { uploadPhoto } from "./actions";
import { createOriginalPhotoUpload, saveOriginalPhoto } from "./original-photo-actions";

interface PhotoUploadProps {
  currentPhotoUrl?: string | null;
  gravatarUrl?: string | null;
  name: string | null;
  hasOriginalPhoto?: boolean;
}

export function PhotoUpload({ currentPhotoUrl, gravatarUrl, name, hasOriginalPhoto = false }: PhotoUploadProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [photoUrl, setPhotoUrl] = useState(currentPhotoUrl);
  const [error, setError] = useState<string | null>(null);
  const [originalUploaded, setOriginalUploaded] = useState(hasOriginalPhoto);
  const originalInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const initials = (name ?? "")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase();

  // Use uploaded photo, then gravatar, then initials
  const displayUrl = photoUrl || gravatarUrl;

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setError(null);

    const formData = new FormData();
    formData.append("photo", file);

    const result = await uploadPhoto(formData);

    if (!result.success) {
      setError(result.error);
    } else if (result.data?.url) {
      setPhotoUrl(result.data.url);
    }

    setIsUploading(false);
  }

  async function handleOriginalUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size === 0 ||
      file.size > 15 * 1024 * 1024
    ) {
      setError("Choose a JPEG, PNG, or WebP image up to 15 MB.");
      return;
    }
    setIsUploading(true);
    setError(null);
    try {
      const signed = await createOriginalPhotoUpload(file.type);
      if (!signed.success) throw new Error(signed.error);
      const response = await fetch(signed.data.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!response.ok) throw new Error("Failed to upload original photo. Please try again.");
      const saved = await saveOriginalPhoto(signed.data.key);
      if (!saved.success) throw new Error(saved.error);
      setOriginalUploaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload original photo");
    } finally {
      setIsUploading(false);
      e.target.value = "";
    }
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
        {isUploading && (
          <div className="absolute inset-0 flex items-center justify-center rounded-full bg-neutral/50">
            <Loader2 className="h-6 w-6 animate-spin text-neutral-content" />
          </div>
        )}
      </div>

      <input ref={inputRef} type="file" accept="image/*" onChange={handleUpload} className="hidden" />

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => inputRef.current?.click()}
        disabled={isUploading}
      >
        <Camera className="mr-2 h-4 w-4" />
        {photoUrl ? "Change Photo" : "Upload Photo"}
      </Button>

      <input
        ref={originalInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Original photo"
        onChange={handleOriginalUpload}
        className="hidden"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => originalInputRef.current?.click()}
        disabled={isUploading || !photoUrl}
      >
        {originalUploaded ? "Replace Original Photo" : "Upload Original Photo"}
      </Button>
      <p className="text-center text-base-content/60 text-xs">
        Original photo: JPEG, PNG, or WebP, up to 15 MB. Upload a profile photo first.
      </p>
      {originalUploaded && (
        <p role="status" className="text-sm text-success">
          Original photo saved
        </p>
      )}

      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}

      <p className="text-center text-base-content/60 text-xs">
        Playa photo preferred
        <br />
        Used in camp directory
      </p>
    </div>
  );
}
