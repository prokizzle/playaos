"use client";
import { type ReactNode, useEffect, useState } from "react";

import type { Result } from "../contracts";
import { isExternalUrl, toEmbedUrl } from "./external-url";

export interface DocumentPreviewBodyProps {
  renderFilePreview?: (props: { url: string; fileName: string }) => ReactNode;
  filePath?: string | null;
  fileName: string;
  externalUrl?: string | null;
  getDownloadUrl: (filePath: string) => Promise<Result<{ url: string }>>;
  open?: boolean;
  className?: string;
  onSignedUrlChange?: (url: string | null) => void;
}
export function DocumentPreviewBody({
  filePath,
  fileName,
  renderFilePreview,
  externalUrl,
  getDownloadUrl,
  open = true,
  className,
  onSignedUrlChange,
}: DocumentPreviewBodyProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt intentionally reloads a failed preview.
  useEffect(() => {
    let current = true;
    setUrl(null);
    setError(null);
    onSignedUrlChange?.(null);
    if (!open || !filePath) return;
    void getDownloadUrl(filePath)
      .then((result) => {
        if (!current) return;
        if (!result.success) {
          setError(result.error);
          return;
        }
        if (!isExternalUrl(result.data.url)) {
          setError("Document URL is unavailable.");
          return;
        }
        setUrl(result.data.url);
        onSignedUrlChange?.(result.data.url);
      })
      .catch(() => {
        if (current) setError("Document could not be loaded.");
      });
    return () => {
      current = false;
    };
  }, [filePath, getDownloadUrl, open, onSignedUrlChange, attempt]);
  const target = url ?? (externalUrl && isExternalUrl(externalUrl) ? externalUrl : null);
  if (error)
    return (
      <div>
        <p role="alert">{error}</p>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setAttempt((value) => value + 1)}>
          Retry document
        </button>
      </div>
    );
  if (!target) return <p>{filePath ? "Loading document…" : "No document preview is available."}</p>;
  return (
    <div className={className}>
      <a href={target} target="_blank" rel="noopener noreferrer" className="link">
        Open {fileName}
      </a>
      {filePath && /\.(mp4|webm|ogg|mov|m4v)(?:$|[?#])/i.test(filePath) ? (
        <video controls src={target} aria-label={fileName} className="max-h-[50vh] w-full">
          <track kind="captions" />
        </video>
      ) : filePath && renderFilePreview ? (
        renderFilePreview({ url: target, fileName })
      ) : (
        <iframe
          title={fileName}
          src={toEmbedUrl(target)}
          className="h-[50vh] w-full border-0"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      )}
    </div>
  );
}
