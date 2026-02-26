import { redirect } from "next/navigation";

import { ExternalLink } from "lucide-react";

import { DocumentList, type DocumentListActions } from "@/components/documents/document-list";
import { createClient } from "@/lib/supabase/server";

import { createSigningRequestForDocument, getDocumentDownloadUrl, signDocument } from "./actions";

export default async function MemberDocumentsPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Profile id = auth user id
  const year = new Date().getFullYear();

  // Get all active documents with signatures
  const { data: documents } = await supabase
    .from("documents")
    .select(`
      *,
      document_signatures!left(*)
    `)
    .eq("year", year)
    .eq("is_active", true)
    .order("document_type", { ascending: false });

  const transformedDocuments =
    documents?.map((d) => {
      const signature = d.document_signatures?.find((s) => s.user_id === user.id);

      return {
        id: d.id,
        name: d.name,
        description: d.description,
        document_type: d.document_type,
        deadline: d.deadline,
        file_path: d.file_path,
        is_signed: !!signature,
        signed_at: signature?.signed_at || null,
        requires_esignature: d.requires_esignature ?? false,
        documenso_document_id: signature?.documenso_document_id || null,
      };
    }) || [];

  const requiredDocuments = transformedDocuments.filter((d) => d.document_type === "required");
  const resourceDocuments = transformedDocuments.filter((d) => d.document_type === "resource");

  // Get past year resource documents (read-only, no signatures needed)
  const { data: pastDocs } = await supabase
    .from("documents")
    .select("id, name, description, file_path, year")
    .eq("document_type", "resource")
    .eq("is_active", true)
    .lt("year", year)
    .order("year", { ascending: false });

  // Group past docs by year
  const pastYearGroups: {
    year: number;
    documents: { id: string; name: string; description: string | null; file_path: string | null }[];
  }[] = [];
  for (const doc of pastDocs || []) {
    let group = pastYearGroups.find((g) => g.year === doc.year);
    if (!group) {
      group = { year: doc.year, documents: [] };
      pastYearGroups.push(group);
    }
    group.documents.push({ id: doc.id, name: doc.name, description: doc.description, file_path: doc.file_path });
  }

  // Actions passed to DocumentList
  const documentActions: DocumentListActions = {
    getDownloadUrl: getDocumentDownloadUrl,
    sign: signDocument,
    createSigningRequest: createSigningRequestForDocument,
  };

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Documents</h1>
      <DocumentList
        requiredDocuments={requiredDocuments}
        resourceDocuments={resourceDocuments}
        pastYearGroups={pastYearGroups}
        actions={documentActions}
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
