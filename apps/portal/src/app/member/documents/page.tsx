import { db } from "@playa-os/db/client";
import { documentSignatures, documents, profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { isSignableDocumentType } from "@playa-os/portal-data/documents/document-types";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, desc, eq, lt } from "drizzle-orm";
import { ExternalLink } from "lucide-react";

import { DocumentList, type DocumentListActions } from "@/components/documents/document-list";

import { getDocumentDownloadUrl, signDocument } from "./actions";

export default async function MemberDocumentsPage() {
  const { profileId, orgId } = await requireOrgContext();

  const activeYear = await getActiveYear(orgId);
  const year = activeYear?.year ?? new Date().getFullYear();

  // Fetch profile name for signature
  const profileData = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { name: true },
  });
  const signerName = profileData?.name ?? "";

  // Get all active documents with signatures for the current year
  const activeDocuments = await db.query.documents.findMany({
    where: and(eq(documents.year, year), eq(documents.isActive, true), eq(documents.orgId, orgId)),
    orderBy: [desc(documents.documentType)],
  });

  const signedDocsRaw = await db.query.documentSignatures.findMany({
    where: and(eq(documentSignatures.userId, profileId), eq(documentSignatures.orgId, orgId)),
    columns: { documentId: true, signedAt: true },
  });

  const signaturesMap = new Map(signedDocsRaw.map((s) => [s.documentId, s]));

  const transformedDocuments = activeDocuments.map((d) => {
    const signature = signaturesMap.get(d.id);
    return {
      id: d.id,
      name: d.name,
      description: d.description,
      document_type: d.documentType,
      deadline: d.deadline,
      file_path: d.filePath,
      content: (d.content ?? null) as WaiverContent | null,
      is_signed: !!signature,
      signed_at: signature?.signedAt || null,
      requires_esignature: d.requiresEsignature ?? false,
    };
  });

  const requiredDocuments = transformedDocuments.filter((d) => isSignableDocumentType(d.document_type));
  const resourceDocuments = transformedDocuments.filter((d) => d.document_type === "resource");

  // Get past year resource documents (read-only, no signatures needed)
  const pastDocsRaw = await db
    .select({
      id: documents.id,
      name: documents.name,
      description: documents.description,
      filePath: documents.filePath,
      year: documents.year,
    })
    .from(documents)
    .where(
      and(
        eq(documents.documentType, "resource"),
        eq(documents.isActive, true),
        lt(documents.year, year),
        eq(documents.orgId, orgId),
      ),
    )
    .orderBy(desc(documents.year));

  // Group past docs by year
  const pastYearGroups: {
    year: number;
    documents: { id: string; name: string; description: string | null; file_path: string | null }[];
  }[] = [];
  for (const doc of pastDocsRaw) {
    let group = pastYearGroups.find((g) => g.year === doc.year);
    if (!group) {
      group = { year: doc.year, documents: [] };
      pastYearGroups.push(group);
    }
    group.documents.push({ id: doc.id, name: doc.name, description: doc.description, file_path: doc.filePath });
  }

  // Actions passed to DocumentList
  const documentActions: DocumentListActions = {
    getDownloadUrl: getDocumentDownloadUrl,
    sign: signDocument,
  };

  return (
    <div className="container space-y-6 py-6">
      <h1 className="font-bold text-2xl">Documents</h1>
      <DocumentList
        requiredDocuments={requiredDocuments}
        resourceDocuments={resourceDocuments}
        pastYearGroups={pastYearGroups}
        signerName={signerName}
        actions={documentActions}
      />

      {/* External Resources */}
      <SectionCard title="External Resources">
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
      </SectionCard>
    </div>
  );
}
