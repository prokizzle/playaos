"use client";

import { useRouter } from "next/navigation";

import type { MemberDocumentPage } from "@playaos/api-client";
import { MemberDocumentHub } from "@playaos/ui-kit";

import { logError } from "@/lib/errors/logger";

import { getDocumentAttachmentUrl, getDocumentDownloadUrl, getSignedCopyUrl, signDocument } from "./actions";
import { DocumentFilePreview } from "./document-file-preview";

/** `loadPage` is the reload bound by the page to the scope it rendered for (#2509 review round 5). */
export function DocumentHub({
  page,
  loadPage,
}: {
  page: MemberDocumentPage;
  loadPage: () => Promise<MemberDocumentPage>;
}) {
  const router = useRouter();
  return (
    <MemberDocumentHub
      page={page}
      loadPage={loadPage}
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
