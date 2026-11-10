"use client";

import { useRouter } from "next/navigation";

import type { MemberDocumentPage } from "@playaos/api-client";
import { MemberDocumentHub } from "@playaos/ui-kit";

import { logError } from "@/lib/errors/logger";

import {
  getDocumentAttachmentUrl,
  getDocumentDownloadUrl,
  getSignedCopyUrl,
  loadMemberDocumentPage,
  signDocument,
} from "./actions";
import { DocumentFilePreview } from "./document-file-preview";

export function DocumentHub({ page }: { page: MemberDocumentPage }) {
  const router = useRouter();
  return (
    <MemberDocumentHub
      page={page}
      loadPage={loadMemberDocumentPage}
      onRefresh={() => router.refresh()}
      onError={logError}
      renderFilePreview={({ url, fileName }) => <DocumentFilePreview url={url} fileName={fileName} />}
      actions={{
        getDownloadUrl: getDocumentDownloadUrl,
        getDownloadAttachmentUrl: getDocumentAttachmentUrl,
        // Sign in the scope this page resolved to, not a fresh unscoped lookup (#2364 review).
        sign: (documentId, signatureDataUrl, legalName) =>
          signDocument(documentId, signatureDataUrl, legalName, page.eventId),
        getSignedCopyUrl,
      }}
    />
  );
}
