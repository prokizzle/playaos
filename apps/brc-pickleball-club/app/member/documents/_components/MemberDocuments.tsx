"use client";

import type { MemberDocumentPage } from "@playaos/api-client";
import { MemberDocumentHub } from "@playaos/ui-kit";
import { useRouter } from "next/navigation";
import {
  loadDocuments,
  getDocumentSourceUrl,
  getDocumentAttachmentUrl,
  signDocument,
  getSignedDocumentUrl,
} from "../actions";

export function MemberDocuments({ page }: { page: MemberDocumentPage }) {
  const router = useRouter();
  return (
    <MemberDocumentHub
      page={page}
      loadPage={async () => {
        const result = await loadDocuments();
        if (!result.success) throw new Error(result.error);
        return result.data;
      }}
      actions={{
        getDownloadUrl: getDocumentSourceUrl,
        getDownloadAttachmentUrl: getDocumentAttachmentUrl,
        sign: signDocument,
        getSignedCopyUrl: getSignedDocumentUrl,
      }}
      onRefresh={() => router.refresh()}
    />
  );
}
