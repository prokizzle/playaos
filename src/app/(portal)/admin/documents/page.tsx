import Link from "next/link";

import { FileSignature } from "lucide-react";

import { DocumentsTable, type DocumentsTableActions } from "@/components/admin/documents-table";
import { UploadDocumentDialog, type UploadDocumentDialogActions } from "@/components/admin/upload-document-dialog";
import { getPresignToken } from "@/lib/documenso/actions";
import { createClient } from "@/lib/supabase/server";

import { createDocument, deleteDocument, getDocumentDownloadUrl, toggleDocumentActive } from "./actions";

export default async function AdminDocumentsPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get documents with signature counts
  const { data: documents } = await supabase
    .from("documents")
    .select(`
      *,
      document_signatures(count)
    `)
    .eq("year", year)
    .order("created_at", { ascending: false });

  // Get total active members count
  const { count: totalMembers } = await supabase
    .from("profiles")
    .select("*", { count: "exact", head: true })
    .eq("status", "active");

  const transformedDocuments =
    documents?.map((d) => {
      return {
        id: d.id,
        name: d.name,
        description: d.description,
        document_type: d.document_type,
        deadline: d.deadline,
        is_active: d.is_active ?? true,
        file_path: d.file_path,
        signed_count: d.document_signatures?.[0]?.count || 0,
        total_members: totalMembers || 0,
        requires_esignature: d.requires_esignature ?? false,
      };
    }) || [];

  // Actions passed to components
  const uploadActions: UploadDocumentDialogActions = {
    create: createDocument,
    getPresignToken,
  };

  const tableActions: DocumentsTableActions = {
    delete: deleteDocument,
    toggleActive: toggleDocumentActive,
    getDownloadUrl: getDocumentDownloadUrl,
  };

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Documents</h1>
        <div className="flex gap-2">
          <Link href="/admin/documents/signatures" className="btn btn-outline">
            <FileSignature className="h-4 w-4" />
            Signed Documents
          </Link>
          <UploadDocumentDialog actions={uploadActions} />
        </div>
      </div>

      <DocumentsTable documents={transformedDocuments} actions={tableActions} />
    </div>
  );
}
