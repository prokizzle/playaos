import Link from "next/link";
import { redirect } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { SignaturesTable } from "@/components/admin/signatures-table";
import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getMemberToken } from "@/lib/playaos/token";

import { deleteSignature, getSignatureDownloadUrl } from "../actions";

export default async function AdminSignaturesPage() {
  const memberToken = await getMemberToken();
  if (!memberToken) redirect("/login");
  const signatures = await getPlayaos(memberToken).documents.listSignatures();

  const transformedSignatures = signatures.map((sig) => ({
    id: sig.id,
    documentId: sig.document_id,
    documentName: sig.document_name || "Unknown Document",
    memberName: sig.member_name || sig.playa_name || "Unknown",
    memberEmail: sig.member_email || "",
    signedAt: sig.signed_at ?? "",
    signedPdfPath: sig.signed_pdf_path,
    signatureImagePath: sig.signature_image_path,
    legalName: sig.legal_name,
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/documents" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <PageHeader
          title="Signed Documents"
          subtitle="All member signatures across documents. Use View or Download for the signed PDF (legacy) or the stored signature image (drawn signatures)."
        />
      </div>

      <SignaturesTable signatures={transformedSignatures} actions={{ deleteSignature, getSignatureDownloadUrl }} />
    </div>
  );
}
