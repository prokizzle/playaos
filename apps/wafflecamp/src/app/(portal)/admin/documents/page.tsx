import Link from "next/link";
import { redirect } from "next/navigation";

import { FileSignature } from "lucide-react";

import { CreateContractDialog, type CreateContractDialogActions } from "@/components/admin/create-contract-dialog";
import { DocumentsTable, type DocumentsTableActions } from "@/components/admin/documents-table";
import { UploadDocumentDialog, type UploadDocumentDialogActions } from "@/components/admin/upload-document-dialog";
import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import {
  browseGoogleDrive,
  createContract,
  createDocument,
  createDocumentUploadUrl,
  deleteDocument,
  getDocumentDownloadUrl,
  toggleDocumentActive,
} from "./actions";

export default async function AdminDocumentsPage() {
  const year = new Date().getFullYear();
  const memberToken = await getMemberToken();
  if (!memberToken) redirect("/login");
  const transformedDocuments = await getPlayaos(memberToken).documents.listForYear(year);

  const uploadActions: UploadDocumentDialogActions = {
    create: createDocument,
    createUploadUrl: createDocumentUploadUrl,
    browseDrive: browseGoogleDrive,
  };

  const contractActions: CreateContractDialogActions = {
    create: createContract,
  };

  const tableActions: DocumentsTableActions = {
    delete: deleteDocument,
    toggleActive: toggleDocumentActive,
    getDownloadUrl: getDocumentDownloadUrl,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents"
        actions={
          <>
            <Link href="/admin/documents/signatures" className="btn btn-outline">
              <FileSignature className="h-4 w-4" />
              Signed Documents
            </Link>
            <CreateContractDialog actions={contractActions} />
            <UploadDocumentDialog actions={uploadActions} />
          </>
        }
      />

      <DocumentsTable documents={transformedDocuments} actions={tableActions} />
    </div>
  );
}
