import Link from "next/link";

import { ArrowLeft } from "lucide-react";

import { SignaturesTable } from "@/components/admin/signatures-table";
import { createServiceClient } from "@/lib/supabase/server";

import { deleteSignature } from "../actions";

export default async function AdminSignaturesPage() {
  const supabase = createServiceClient();

  // Fetch signatures with document name and member profile info
  // Use service client to bypass RLS and see all member signatures
  const { data: signatures } = await supabase
    .from("document_signatures")
    .select(`
      id,
      document_id,
      user_id,
      signed_at,
      documenso_document_id,
      signed_pdf_path,
      documents!document_id(name, requires_esignature, documenso_template_id),
      profiles!user_id(name, email, playa_name)
    `)
    .order("signed_at", { ascending: false });

  const transformedSignatures = (signatures || []).map((sig) => ({
    id: sig.id,
    documentId: sig.document_id,
    documentName: sig.documents?.name || "Unknown Document",
    memberName: sig.profiles?.name || sig.profiles?.playa_name || "Unknown",
    memberEmail: sig.profiles?.email || "",
    signedAt: sig.signed_at ?? "",
    documensoDocumentId: sig.documenso_document_id,
    hasEsignature: sig.documents?.requires_esignature ?? false,
  }));

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/documents" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="font-bold text-2xl">Signed Documents</h1>
      </div>

      <p className="text-base-content/60 text-sm">
        All member signatures across documents. E-signature documents include a downloadable signed PDF.
      </p>

      <SignaturesTable signatures={transformedSignatures} actions={{ deleteSignature }} />
    </div>
  );
}
