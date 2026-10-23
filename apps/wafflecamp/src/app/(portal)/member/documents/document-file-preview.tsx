"use client";

import { useCallback } from "react";

import { DocumentPreviewBody } from "@/components/documents/document-preview-body";

/** Retain the camp's existing Office/PDF renderer without coupling the kit to it. */
export function DocumentFilePreview({ url, fileName }: { url: string; fileName: string }) {
  const getDownloadUrl = useCallback(async () => ({ success: true as const, data: { url } }), [url]);
  return <DocumentPreviewBody filePath={url} fileName={fileName} getDownloadUrl={getDownloadUrl} />;
}
