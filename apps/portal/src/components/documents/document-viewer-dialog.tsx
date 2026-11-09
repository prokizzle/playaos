"use client";

import { useEffect, useRef, useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";
import { Download, ExternalLink, X } from "lucide-react";

import { resolvePreviewMode } from "./document-preview";

interface DocumentViewerDialogProps {
  filePath: string;
  fileName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  getDownloadUrl: (filePath: string) => Promise<{ url?: string; error?: string }>;
  /** Document ID for viewing the native signed PDF instead of the original */
  signedDocumentId?: string | null;
  /**
   * The signature whose PDF to open. A member can hold several signatures on one document (a legacy
   * one and a re-sign for the event); without it the route returns the member's first.
   */
  signedSignatureId?: string | null;
}

// Cap the inline text preview so a large upload can't freeze the tab; the file is always
// downloadable in full via the header button.
const MAX_TEXT_PREVIEW_CHARS = 200_000;

export function DocumentViewerDialog({
  filePath,
  fileName,
  open,
  onOpenChange,
  getDownloadUrl,
  signedDocumentId,
  signedSignatureId,
}: DocumentViewerDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textTruncated, setTextTruncated] = useState(false);
  const [textFailed, setTextFailed] = useState(false);

  // A signed document is always a generated PDF regardless of its display name (which usually
  // has no `.pdf` extension), so force pdf mode — otherwise it falls back to download-only.
  const mode = signedDocumentId ? "pdf" : resolvePreviewMode(fileName);

  useEffect(() => {
    let active = true;
    if (open) {
      dialogRef.current?.showModal();
      setLoading(true);
      setError(null);

      if (signedDocumentId) {
        // Fetch the native signed PDF via member API
        const query = new URLSearchParams({ docId: signedDocumentId });
        if (signedSignatureId) query.set("signatureId", signedSignatureId);
        fetch(`/api/member/documents/signed-pdf?${query}`)
          .then(async (res) => {
            if (!active) return;
            if (res.status === 202) {
              setError("Your signed PDF is being generated. Please close and try again in a moment.");
              return;
            }
            if (!res.ok) {
              const err = await res.json().catch(() => ({ error: "Failed to load signed document" }));
              if (active) setError(err.error || "Failed to load signed document");
              return;
            }
            // The endpoint 302-redirects to a cross-origin signed storage URL. Use the final
            // redirected URL so the PDF loads cross-origin (no app-origin blob: that could
            // execute HTML if its content-type were ever wrong) and we don't buffer the whole
            // PDF into memory.
            setSignedUrl(res.url);
          })
          .catch((error) => {
            if (!active) return;
            setError("Failed to load signed document");
            logError(error, {
              action: "DocumentViewerDialog.fetchSignedPdf",
              extra: { signedDocumentId, signedSignatureId },
            });
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      } else {
        getDownloadUrl(filePath)
          .then((result) => {
            if (!active) return;
            if (result.error) {
              setError(result.error);
            } else if (result.url) {
              setSignedUrl(result.url);
            }
          })
          .catch((error) => {
            if (!active) return;
            setError("Failed to load document");
            logError(error, {
              action: "DocumentViewerDialog.getDownloadUrl",
              extra: { filePath },
            });
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      }
    } else {
      dialogRef.current?.close();
      setSignedUrl(null);
      setError(null);
    }
    // Invalidate this run's async work when open/filePath/signedDocumentId changes (or on
    // unmount) so a slower previous request can't resolve later and overwrite a newer
    // document's state. signedUrl is intentionally not a dependency — every preview URL is a
    // plain cross-origin https URL now, so there's no blob: to revoke.
    return () => {
      active = false;
    };
  }, [open, filePath, getDownloadUrl, signedDocumentId, signedSignatureId]);

  // Plain-text preview: fetch the file and render it as React-escaped text (never HTML).
  // This is the safe replacement for the removed third-party TXT renderer (PLA-821).
  useEffect(() => {
    if (mode !== "text" || !signedUrl) {
      setTextContent(null);
      setTextTruncated(false);
      setTextFailed(false);
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    setTextContent(null);
    setTextTruncated(false);
    setTextFailed(false);

    (async () => {
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      try {
        const res = await fetch(signedUrl, { signal: controller.signal });
        // Treat non-2xx (e.g. an expired signed URL → 403) as a failure so we fall back to
        // Download instead of rendering an error body as the file's contents.
        if (!res.ok || !res.body) throw new Error(`text preview fetch failed: ${res.status}`);

        // Stream and stop once we have enough for the preview, so a large upload can't be
        // pulled fully into memory just to be truncated afterward.
        reader = res.body.getReader();
        const decoder = new TextDecoder();
        let text = "";
        while (text.length < MAX_TEXT_PREVIEW_CHARS) {
          const { done, value } = await reader.read();
          if (done) break;
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode(); // flush any buffered trailing multibyte bytes
        // Truncated if the last chunk overshot the cap, or (when it landed exactly on the
        // cap) if the stream still has more — a file that ends exactly at the cap is not.
        let truncated = text.length > MAX_TEXT_PREVIEW_CHARS;
        if (!truncated && text.length === MAX_TEXT_PREVIEW_CHARS) {
          truncated = !(await reader.read()).done;
        }
        if (cancelled) return;
        setTextContent(text.slice(0, MAX_TEXT_PREVIEW_CHARS));
        setTextTruncated(truncated);
      } catch (error) {
        // An abort from cleanup (dialog closed / file switched) is expected — ignore it.
        if (cancelled) return;
        setTextFailed(true);
        logError(error, { action: "DocumentViewerDialog.loadText", extra: { filePath } });
      } finally {
        // Release the stream whether we finished, broke early at the cap, or errored mid-read.
        await reader?.cancel().catch(() => undefined);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort(); // stop the in-flight fetch/stream, not just flip the flag
    };
  }, [mode, signedUrl, filePath]);

  const ready = !!signedUrl && !loading && !error;
  const showDownloadFallback = ready && (mode === "download" || (mode === "text" && textFailed));

  return (
    <dialog ref={dialogRef} className="modal modal-bottom sm:modal-middle" onClose={() => onOpenChange(false)}>
      <div className="modal-box flex h-[90vh] max-w-5xl flex-col p-0">
        {/* Header */}
        <div className="flex items-center justify-between border-base-300 border-b px-4 py-3">
          <h3 className="truncate font-bold text-lg">{fileName}</h3>
          <div className="flex items-center gap-2">
            {signedUrl && (
              <Button asChild variant="outline" size="sm">
                <a href={signedUrl} target="_blank" rel="noopener noreferrer">
                  <Download className="h-4 w-4" />
                  Download
                </a>
              </Button>
            )}
            <Button variant="ghost" size="sm" className="btn-circle" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-auto">
          {loading && (
            <div className="flex h-full items-center justify-center">
              <span className="loading loading-spinner loading-lg" />
              <span className="ml-3">Loading document...</span>
            </div>
          )}

          {error && (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-8">
              <p role="alert" className="text-error">
                {error}
              </p>
            </div>
          )}

          {ready && mode === "video" && (
            <div className="flex h-full items-center justify-center bg-neutral p-4">
              {/* biome-ignore lint/a11y/useMediaCaption: user-uploaded content, no captions available */}
              <video controls className="max-h-full max-w-full" src={signedUrl ?? undefined} />
            </div>
          )}

          {ready && mode === "image" && (
            <div className="flex h-full items-center justify-center bg-neutral p-4">
              {/* biome-ignore lint/performance/noImgElement: preview of an arbitrary-dimension user upload via a temporary signed URL — next/image needs configured remote domains + known dimensions */}
              <img src={signedUrl ?? undefined} alt={fileName} className="max-h-full max-w-full object-contain" />
            </div>
          )}

          {ready && mode === "pdf" && (
            // Native browser PDF viewer. No `sandbox`: Chromium's built-in PDF viewer renders
            // a blank frame inside a script-less sandbox. referrerPolicy keeps the
            // time-limited signed URL from leaking as a referrer if the viewer opens a link.
            <iframe
              title={fileName}
              src={signedUrl ?? undefined}
              referrerPolicy="no-referrer"
              className="h-full w-full"
            />
          )}

          {ready &&
            mode === "text" &&
            !textFailed &&
            (textContent === null ? (
              <div className="flex h-full items-center justify-center">
                <span className="loading loading-spinner loading-lg" />
              </div>
            ) : (
              <pre className="h-full overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-sm">
                {textContent}
                {textTruncated && (
                  <span className="mt-4 block text-base-content/50 italic">
                    … preview truncated. Use Download to view the full file.
                  </span>
                )}
              </pre>
            ))}

          {/* Office / unknown types, or a failed text fetch — no safe inline preview. */}
          {showDownloadFallback && (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
              <p className="text-base-content/70">Preview unavailable. Use the Download button to open this file.</p>
              <Button asChild variant="primary" size="sm">
                <a href={signedUrl ?? undefined} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" />
                  Open in new tab
                </a>
              </Button>
            </div>
          )}
        </div>

        {/* Fallback footer — always available when we have a URL but hit a load error */}
        {signedUrl && !loading && error && (
          <div className="border-base-300 border-t px-4 py-3 text-center">
            <Button asChild variant="primary" size="sm">
              <a href={signedUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" />
                Open in new tab
              </a>
            </Button>
          </div>
        )}
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit">close</button>
      </form>
    </dialog>
  );
}
