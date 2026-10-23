"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Download, ExternalLink, X } from "lucide-react";

import { isExternalUrl } from "@/lib/documents/external-url";
import type { Result } from "@/lib/errors/result";

import { DocumentPreviewBody } from "./document-preview-body";

function revokeBlobUrl(url: string | null) {
  if (url?.startsWith("blob:")) {
    URL.revokeObjectURL(url);
  }
}

interface DocumentViewerDialogProps {
  filePath?: string | null;
  /** When set (e.g. HTML contracts), preview is rendered from this string instead of storage. */
  htmlContent?: string | null;
  fileName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  getDownloadUrl: (filePath: string) => Promise<Result<{ url: string }>>;
  /** External URL to embed via iframe instead of loading from storage */
  externalUrl?: string | null;
}

export function DocumentViewerDialog({
  filePath,
  htmlContent,
  fileName,
  open,
  onOpenChange,
  getDownloadUrl,
  externalUrl,
}: DocumentViewerDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headerSignedUrlRef = useRef<string | null>(null);
  const triggerElementRef = useRef<HTMLElement | null>(null);
  const [headerSignedUrl, setHeaderSignedUrl] = useState<string | null>(null);

  const restoreTriggerFocus = useCallback(() => {
    const triggerElement = triggerElementRef.current;
    if (triggerElement?.isConnected) {
      triggerElement.focus();
    }
  }, []);

  const handleHeaderSignedUrlChange = useCallback((nextUrl: string | null) => {
    setHeaderSignedUrl((prev) => {
      if (prev !== nextUrl) {
        revokeBlobUrl(prev);
      }
      return nextUrl;
    });
  }, []);

  useEffect(() => {
    headerSignedUrlRef.current = headerSignedUrl;
  }, [headerSignedUrl]);

  useEffect(() => {
    return () => {
      revokeBlobUrl(headerSignedUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (open) {
      triggerElementRef.current =
        globalThis.document.activeElement instanceof HTMLElement ? globalThis.document.activeElement : null;
      if (!dialogRef.current?.open) {
        dialogRef.current?.showModal();
      }
    } else {
      if (dialogRef.current?.open) {
        dialogRef.current.close();
      }
      handleHeaderSignedUrlChange(null);
      restoreTriggerFocus();
    }
  }, [handleHeaderSignedUrlChange, open, restoreTriggerFocus]);

  return (
    <dialog
      ref={dialogRef}
      className="modal modal-bottom sm:modal-middle"
      aria-modal="true"
      onClose={() => onOpenChange(false)}
    >
      <div className="modal-box flex h-[90svh] w-11/12 max-w-5xl flex-col p-0">
        {/* Header */}
        <div className="flex items-center justify-between border-base-300 border-b px-4 py-3">
          <h3 className="truncate font-bold text-lg">{fileName}</h3>
          <div className="flex items-center gap-2">
            {htmlContent?.trim() ? null : isExternalUrl(externalUrl) ? (
              <a href={externalUrl} className="btn btn-outline btn-sm" target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" />
                Open original
              </a>
            ) : headerSignedUrl ? (
              <a href={headerSignedUrl} className="btn btn-outline btn-sm" target="_blank" rel="noopener noreferrer">
                <Download className="h-4 w-4" />
                Download
              </a>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              onClick={() => onOpenChange(false)}
              aria-label="Close document preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-auto">
          {open && htmlContent?.trim() ? (
            <iframe
              title={fileName}
              srcDoc={htmlContent}
              className="h-full min-h-[16rem] w-full border-0 bg-white"
              sandbox=""
            />
          ) : (
            open && (
              <DocumentPreviewBody
                open={open}
                filePath={filePath}
                fileName={fileName}
                externalUrl={externalUrl}
                getDownloadUrl={getDownloadUrl}
                onSignedUrlChange={handleHeaderSignedUrlChange}
                className="h-full min-h-0"
              />
            )
          )}
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit">close</button>
      </form>
    </dialog>
  );
}
