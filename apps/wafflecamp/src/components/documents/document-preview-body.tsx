"use client";

import { useEffect, useRef, useState } from "react";

import dynamic from "next/dynamic";

import "@cyntler/react-doc-viewer/dist/index.css";

import { isExternalUrl, toEmbedUrl } from "@/lib/documents/external-url";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

const DocViewer = dynamic(() => import("@cyntler/react-doc-viewer").then((m) => m.default), { ssr: false });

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

export interface DocumentPreviewBodyProps {
  filePath?: string | null;
  fileName: string;
  externalUrl?: string | null;
  getDownloadUrl: (filePath: string) => Promise<Result<{ url: string }>>;
  /** When false, clears loaded URLs (e.g. dialog closed). Defaults to true. */
  open?: boolean;
  /** Outer wrapper classes (e.g. height for embedded previews) */
  className?: string;
  /** Notified when a storage signed URL is available (for download button in parent chrome). */
  onSignedUrlChange?: (url: string | null) => void;
}

/**
 * Renders document content (PDF via doc viewer, video, external iframe, etc.).
 * Shared by the full-screen viewer dialog and the sign-document flow.
 */
export function DocumentPreviewBody({
  filePath,
  fileName,
  externalUrl,
  getDownloadUrl,
  open = true,
  className = "min-h-0 flex-1",
  onSignedUrlChange,
}: DocumentPreviewBodyProps) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rendererLoadError, setRendererLoadError] = useState<string | null>(null);
  // biome-ignore lint/suspicious/noExplicitAny: DocViewerRenderers is typed as any[] by the library
  const [renderers, setRenderers] = useState<any[] | null>(null);
  const onSignedUrlChangeRef = useRef(onSignedUrlChange);

  useEffect(() => {
    onSignedUrlChangeRef.current = onSignedUrlChange;
  }, [onSignedUrlChange]);

  useEffect(() => {
    let active = true;

    import("@cyntler/react-doc-viewer")
      .then((m) => {
        if (!active) return;
        setRenderers(m.DocViewerRenderers);
        setRendererLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        setRenderers([]);
        setRendererLoadError("Failed to load document preview.");
        logError(err, { action: "DocumentPreviewBody.loadRenderers" });
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    if (!open) {
      setSignedUrl((prev) => {
        if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
        return null;
      });
      onSignedUrlChangeRef.current?.(null);
      setError(null);
      return () => controller.abort();
    }

    setLoading(true);
    setError(null);

    if (isExternalUrl(externalUrl)) {
      setSignedUrl((prev) => {
        if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
        return null;
      });
      onSignedUrlChangeRef.current?.(null);
      if (!controller.signal.aborted) {
        setLoading(false);
      }
      return () => controller.abort();
    }

    if (filePath) {
      getDownloadUrl(filePath)
        .then((result) => {
          if (controller.signal.aborted) return;
          if (!result.success) {
            setError(result.error);
            onSignedUrlChangeRef.current?.(null);
          } else {
            setSignedUrl(result.data.url);
            onSignedUrlChangeRef.current?.(result.data.url);
          }
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setError("Failed to load document");
          logError(err, {
            action: "DocumentPreviewBody.getDownloadUrl",
            extra: { filePath },
          });
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLoading(false);
          }
        });
    } else {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }

    return () => {
      controller.abort();
      setSignedUrl((prev) => {
        if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
        return null;
      });
      onSignedUrlChangeRef.current?.(null);
      setError(null);
    };
  }, [open, filePath, getDownloadUrl, externalUrl]);

  return (
    <div className={className}>
      {loading && (
        <div className="flex h-full min-h-[12rem] items-center justify-center">
          <span className="loading loading-spinner loading-lg" />
          <span className="ml-3">Loading document...</span>
        </div>
      )}

      {error && (
        <div className="flex min-h-[12rem] flex-col items-center justify-center gap-4 p-8">
          <p className="text-error">{error}</p>
        </div>
      )}

      {!loading &&
        !error &&
        rendererLoadError &&
        signedUrl &&
        !isExternalUrl(externalUrl) &&
        !isVideoFile(fileName) && (
          <div className="flex min-h-[12rem] flex-col items-center justify-center gap-4 p-8">
            <p className="text-error">{rendererLoadError}</p>
          </div>
        )}

      {!loading && !error && isExternalUrl(externalUrl) && (
        <div className="relative h-full min-h-[16rem] w-full">
          <iframe
            src={toEmbedUrl(externalUrl)}
            className="h-full min-h-[16rem] w-full border-0"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            allow="autoplay; encrypted-media"
            referrerPolicy="no-referrer"
            allowFullScreen
            title={fileName}
          />
          <div className="absolute inset-x-0 bottom-0 bg-base-200/80 px-4 py-2 text-center text-base-content/60 text-xs">
            Content not loading?{" "}
            <a href={externalUrl} target="_blank" rel="noopener noreferrer" className="link link-primary">
              Open it directly
            </a>
          </div>
        </div>
      )}

      {signedUrl && !loading && !error && !isExternalUrl(externalUrl) && isVideoFile(fileName) && (
        <div className="flex h-full min-h-[12rem] items-center justify-center bg-black p-4">
          {/* biome-ignore lint/a11y/useMediaCaption: user-uploaded content, no captions available */}
          <video controls className="max-h-full max-w-full" src={signedUrl} />
        </div>
      )}

      {signedUrl &&
        !loading &&
        !error &&
        !rendererLoadError &&
        !isExternalUrl(externalUrl) &&
        !isVideoFile(fileName) &&
        renderers && (
          <div className="h-full min-h-[16rem]">
            <DocViewer
              documents={[{ uri: signedUrl, fileName, fileType: getFileType(fileName) }]}
              pluginRenderers={renderers}
              config={{
                header: { disableHeader: true },
              }}
              style={{ height: "100%", minHeight: "16rem" }}
            />
          </div>
        )}

      {signedUrl &&
        !loading &&
        !error &&
        !rendererLoadError &&
        !isExternalUrl(externalUrl) &&
        !isVideoFile(fileName) &&
        !renderers && (
          <div className="flex min-h-[12rem] items-center justify-center">
            <span className="loading loading-spinner loading-lg" />
          </div>
        )}
    </div>
  );
}
