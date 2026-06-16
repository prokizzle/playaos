import { useState } from "react";

import type { Document } from "./types";

export function useDocumentDialogs() {
  const [signingDoc, setSigningDoc] = useState<Document | null>(null);
  const [viewingDoc, setViewingDoc] = useState<Document | null>(null);
  const [previewDoc, setPreviewDoc] = useState<Document | null>(null);
  const [pastYearOpen, setPastYearOpen] = useState(false);

  return {
    signingDoc,
    openSign: setSigningDoc,
    closeSign: () => setSigningDoc(null),
    viewingDoc,
    openView: setViewingDoc,
    closeView: () => setViewingDoc(null),
    previewDoc,
    openPreview: setPreviewDoc,
    closePreview: () => setPreviewDoc(null),
    pastYearOpen,
    togglePastYear: () => setPastYearOpen((open) => !open),
  };
}
