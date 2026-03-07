import Link from "next/link";

import { desc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";

import { SignaturesTable } from "@/components/admin/signatures-table";
import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { documentSignatures, documents, profiles } from "@/lib/drizzle/schema/schema";

import { deleteSignature } from "../actions";

export default async function AdminSignaturesPage() {
  await requireOrgContext();

  // Fetch signatures with document name and member profile info
  const signaturesData = await db
    .select({
      id: documentSignatures.id,
      documentId: documentSignatures.documentId,
      signedAt: documentSignatures.signedAt,
      documensoDocumentId: documentSignatures.documensoDocumentId,
      documentName: documents.name,
      requiresEsignature: documents.requiresEsignature,
      profileName: profiles.name,
      profileEmail: profiles.email,
      profilePlayaName: profiles.playaName,
    })
    .from(documentSignatures)
    .leftJoin(documents, eq(documentSignatures.documentId, documents.id))
    .leftJoin(profiles, eq(documentSignatures.userId, profiles.id))
    .orderBy(desc(documentSignatures.signedAt));

  const transformedSignatures = signaturesData.map((sig) => ({
    id: sig.id,
    documentId: sig.documentId,
    documentName: sig.documentName || "Unknown Document",
    memberName: sig.profileName || sig.profilePlayaName || "Unknown",
    memberEmail: sig.profileEmail || "",
    signedAt: sig.signedAt ?? "",
    documensoDocumentId: sig.documensoDocumentId,
    hasEsignature: sig.requiresEsignature ?? false,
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

      <SectionCard noPadding>
        <SignaturesTable signatures={transformedSignatures} actions={{ deleteSignature }} />
      </SectionCard>
    </div>
  );
}
