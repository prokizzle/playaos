"use client";

import { useEffect, useRef, useState } from "react";

import dynamic from "next/dynamic";

import { Button } from "@playaos/ui-kit";
import { Download, ExternalLink, X } from "lucide-react";
import "@cyntler/react-doc-viewer/dist/index.css";

import { logError } from "@playa-os/portal-infra/errors/logger";

import { type DocViewerRendererLike, excludeUnsafeRenderers } from "./doc-viewer-renderers";

const DocViewer = dynamic(() => import("@cyntler/react-doc-viewer").then((m) => m.default), { ssr: false });

interface DocumentViewerDialogProps {
  filePath: string;
  fileName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  getDownloadUrl: (filePath: string) => Promise<{ url?: string; error?: string }>;
  /** Document ID for viewing the native signed PDF instead of the original */
  signedDocumentId?: string | null;
}

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);

function getFileExtension(name: string): string | undefined {
  return name.split(".").pop()?.toLowerCase();
}

function isVideoFile(name: string): boolean {
  const ext = getFileExtension(name);
  return !!ext && VIDEO_EXTENSIONS.has(ext);
}

function getFileType(name: string): string | undefined {
  const ext = getFileExtension(name);
  if (!ext) return undefined;

  const typeMap: Record<string, string> = {
    pdf: "pdf",
    png: "png",
    jpg: "jpg",
    jpeg: "jpeg",
    gif: "gif",
    bmp: "bmp",
    doc: "doc",
    docx: "docx",
    xls: "xls",
    xlsx: "xlsx",
    ppt: "ppt",
    pptx: "pptx",
    csv: "csv",
    txt: "txt",
  };

  return typeMap[ext];
}

export function DocumentViewerDialog({
  filePath,
  fileName,
  open,
  onOpenChange,
  getDownloadUrl,
  signedDocumentId,
}: DocumentViewerDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // biome-ignore lint/suspicious/noExplicitAny: DocViewerRenderers is typed as any[] by the library
  const [renderers, setRenderers] = useState<any[] | null>(null);

  // Load renderers on mount (client-side only). TXTRenderer is excluded for security
  // (PLA-821) via excludeUnsafeRenderers. On chunk-load failure we store an empty set,
  // which the render path treats as "preview unavailable" and offers a download instead
  // (null = still loading, non-empty = ready, empty = failed).
  useEffect(() => {
    import("@cyntler/react-doc-viewer")
      .then((m) => {
        setRenderers(excludeUnsafeRenderers(m.DocViewerRenderers as DocViewerRendererLike[]));
      })
      .catch((error) => {
        logError(error, { action: "DocumentViewerDialog.loadRenderers" });
        setRenderers([]);
      });
  }, []);

  useEffect(() => {
    if (open) {
      dialogRef.current?.showModal();
      setLoading(true);
      setError(null);

      if (signedDocumentId) {
        // Fetch the native signed PDF via member API
        fetch(`/api/member/documents/signed-pdf?docId=${signedDocumentId}`)
          .then(async (res) => {
            if (res.status === 202) {
              setError("Your signed PDF is being generated. Please close and try again in a moment.");
              return;
            }
            if (!res.ok) {
              const err = await res.json().catch(() => ({ error: "Failed to load signed document" }));
              setError(err.error || "Failed to load signed document");
              return;
            }
            const blob = await res.blob();
            setSignedUrl(URL.createObjectURL(blob));
          })
          .catch((error) => {
            setError("Failed to load signed document");
            logError(error, {
              action: "DocumentViewerDialog.fetchSignedPdf",
              extra: { signedDocumentId },
            });
          })
          .finally(() => setLoading(false));
      } else {
        getDownloadUrl(filePath)
          .then((result) => {
            if (result.error) {
              setError(result.error);
            } else if (result.url) {
              setSignedUrl(result.url);
            }
          })
          .catch((error) => {
            setError("Failed to load document");
            logError(error, {
              action: "DocumentViewerDialog.getDownloadUrl",
              extra: { filePath },
            });
          })
          .finally(() => setLoading(false));
      }
    } else {
      dialogRef.current?.close();
      // Revoke blob URL if we created one
      if (signedUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(signedUrl);
      }
      setSignedUrl(null);
      setError(null);
    }
  }, [open, filePath, getDownloadUrl, signedDocumentId, signedUrl]);

  const fileType = getFileType(fileName);
  // <DocViewer> can only render a file when a loaded renderer advertises its type — this
  // mirrors the library's own matching. TXTRenderer is removed for security (PLA-821), so
  // .txt — and any unsupported type, or a failed renderer chunk — uses the download
  // fallback instead of the library's "No Renderer Error!".
  const hasMatchingRenderer =
    !!fileType &&
    (renderers?.some((renderer: DocViewerRendererLike) => renderer.fileTypes?.includes(fileType)) ?? false);
  const showDocViewer = renderers !== null && hasMatchingRenderer;
  const showDownloadFallback = renderers !== null && !hasMatchingRenderer;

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
              <p className="text-error">{error}</p>
            </div>
          )}

          {signedUrl && !loading && !error && isVideoFile(fileName) && (
            <div className="flex h-full items-center justify-center bg-neutral p-4">
              {/* biome-ignore lint/a11y/useMediaCaption: user-uploaded content, no captions available */}
              <video controls className="max-h-full max-w-full" src={signedUrl} />
            </div>
          )}

          {signedUrl && !loading && !error && !isVideoFile(fileName) && renderers === null && (
            <div className="flex h-full items-center justify-center">
              <span className="loading loading-spinner loading-lg" />
            </div>
          )}

          {signedUrl && !loading && !error && !isVideoFile(fileName) && showDocViewer && (
            <div className="h-full">
              <DocViewer
                documents={[{ uri: signedUrl, fileName, fileType }]}
                pluginRenderers={renderers}
                config={{
                  header: { disableHeader: true },
                }}
                style={{ height: "100%" }}
              />
            </div>
          )}

          {/* No inline preview available (txt disabled for security, or the renderer
              chunk failed to load) — offer the download fallback. */}
          {signedUrl && !loading && !error && !isVideoFile(fileName) && showDownloadFallback && (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
              <p className="text-base-content/70">Preview unavailable. Use the Download button to open this file.</p>
              <Button asChild variant="primary" size="sm">
                <a href={signedUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" />
                  Open in new tab
                </a>
              </Button>
            </div>
          )}
        </div>

        {/* Fallback footer — always available when we have a URL */}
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
