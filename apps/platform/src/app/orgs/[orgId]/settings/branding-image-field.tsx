"use client";

import { useId, useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { ActionResult, UploadResult } from "./actions";

interface BrandingImageFieldProps {
  label: string;
  currentUrl: string | null;
  uploadAction: (formData: FormData) => Promise<UploadResult>;
  removeAction: () => Promise<ActionResult>;
}

export function BrandingImageField({ label, currentUrl, uploadAction, removeAction }: BrandingImageFieldProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    const formData = new FormData();
    formData.append("file", file);
    startTransition(async () => {
      try {
        const result = await uploadAction(formData);
        if (result.success) {
          router.refresh();
        } else {
          setError(result.error ?? "Upload failed");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed");
      }
      if (inputRef.current) inputRef.current.value = "";
    });
  };

  const handleRemove = () => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await removeAction();
        if (result.success) {
          router.refresh();
        } else {
          setError(result.error ?? "Remove failed");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Remove failed");
      }
    });
  };

  return (
    <fieldset className="fieldset">
      <legend className="fieldset-legend">{label}</legend>

      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}

      <div className="flex items-center gap-4">
        {currentUrl ? (
          // biome-ignore lint/performance/noImgElement: preview uses a runtime URL, dimensions unknown
          <img src={currentUrl} alt={`${label} preview`} className="max-h-24 rounded border border-base-300" />
        ) : (
          <div className="flex h-24 w-24 items-center justify-center rounded border border-base-300 border-dashed text-base-content/60 text-xs">
            No image
          </div>
        )}

        <div className="flex flex-col gap-2">
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label={`${label} file`}
            onChange={handleFileChange}
            disabled={isPending}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={isPending}
            onClick={() => inputRef.current?.click()}
          >
            {isPending ? "Uploading…" : currentUrl ? "Replace" : "Choose file"}
          </Button>
          {currentUrl && (
            <Button type="button" variant="ghost" size="sm" disabled={isPending} onClick={handleRemove}>
              Remove
            </Button>
          )}
        </div>
      </div>
    </fieldset>
  );
}
