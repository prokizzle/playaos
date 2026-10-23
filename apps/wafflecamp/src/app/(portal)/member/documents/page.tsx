import { redirect } from "next/navigation";

import { ExternalLink } from "lucide-react";

import { DocumentList, type DocumentListActions } from "@/components/documents/document-list";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { getDocumentAttachmentUrl, getDocumentDownloadUrl, getSignedCopyUrl, signDocument } from "./actions";

export default async function MemberDocumentsPage() {
  const token = await getMemberToken();
  if (!token) redirect("/login");
  const domains = getPlayaos(token);
  const member = await domains.session.getCurrentMember();
  if (!member) redirect("/login");
  const { defaultLegalName, requiredDocuments, resourceDocuments, pastYearGroups } =
    await domains.documents.getMemberPage(new Date().getFullYear(), member.id);

  const documentActions: DocumentListActions = {
    getDownloadUrl: getDocumentDownloadUrl,
    getDownloadAttachmentUrl: getDocumentAttachmentUrl,
    sign: signDocument,
    getSignedCopyUrl,
  };

  return (
    <div className="container space-y-6 px-4 py-6 sm:px-6">
      <h1 className="font-bold text-2xl">Documents</h1>
      <DocumentList
        requiredDocuments={requiredDocuments}
        resourceDocuments={resourceDocuments}
        pastYearGroups={pastYearGroups}
        actions={documentActions}
        defaultLegalName={defaultLegalName}
      />

      {/* External Resources */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">External Resources</h2>
          <div className="space-y-2">
            <a
              href="https://docs.google.com/spreadsheets/u/0/d/1t2KvCRFsTvoLiFeo9ewsCgPUFzfgo0Re3AgDq05AdlU/pub"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 text-primary hover:underline"
            >
              <ExternalLink className="h-4 w-4" />
              Burning Man Packing List
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
