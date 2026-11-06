import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { documents, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Button, Card } from "@playaos/ui-kit";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { FileSignature, Sparkles } from "lucide-react";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeature } from "@/lib/event-features";
import { getRequestEventContext } from "@/lib/request-event-context";

import { createDocument, deleteDocument, getDocumentDownloadUrl, toggleDocumentActive } from "./actions";
import { DocumentsTable, type DocumentsTableActions } from "./documents-table";
import { UploadDocumentDialog, type UploadDocumentDialogActions } from "./upload-document-dialog";

export default async function AdminDocumentsPage() {
  const context = await requireAdminContext();
  await requireEventFeature("DocumentManagement", "admin");
  const { orgId } = context;
  const selectedEvent = await getRequestEventContext(delegatedScopeActor(context, true), "manage");
  const year = selectedEvent?.startDate ? Number(selectedEvent.startDate.slice(0, 4)) : new Date().getFullYear();

  const docsData = await dbAdmin
    .select({
      id: documents.id,
      name: documents.name,
      description: documents.description,
      documentType: documents.documentType,
      deadline: documents.deadline,
      isActive: documents.isActive,
      filePath: documents.filePath,
      requiresEsignature: documents.requiresEsignature,
      signedCount: sql<number>`(SELECT COUNT(*) FROM document_signatures ds WHERE ds.document_id = ${documents.id})`,
    })
    .from(documents)
    .where(
      and(
        eq(documents.orgId, orgId),
        selectedEvent
          ? eq(documents.eventId, selectedEvent.id)
          : and(eq(documents.year, year), isNull(documents.eventId)),
      ),
    )
    .orderBy(desc(documents.createdAt));

  const [totalMembersRow] = await dbAdmin
    .select({ count: sql<number>`count(*)` })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active")));

  const totalMembers = Number(totalMembersRow?.count ?? 0);

  const transformedDocuments = docsData.map((d) => ({
    id: d.id,
    name: d.name,
    description: d.description,
    document_type: d.documentType,
    deadline: d.deadline,
    is_active: d.isActive ?? true,
    file_path: d.filePath,
    signed_count: Number(d.signedCount ?? 0),
    total_members: totalMembers,
    requires_esignature: d.requiresEsignature ?? false,
  }));

  const uploadActions: UploadDocumentDialogActions = {
    create: createDocument.bind(null, selectedEvent?.id ?? null),
  };

  const tableActions: DocumentsTableActions = {
    delete: deleteDocument,
    toggleActive: toggleDocumentActive,
    getDownloadUrl: getDocumentDownloadUrl,
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Documents</h1>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/admin/documents/waiver-builder">
              <Sparkles className="h-4 w-4" />
              Waiver Builder
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/documents/signatures">
              <FileSignature className="h-4 w-4" />
              Signed Documents
            </Link>
          </Button>
          <UploadDocumentDialog actions={uploadActions} />
        </div>
      </div>

      <Card noPadding>
        <DocumentsTable documents={transformedDocuments} actions={tableActions} />
      </Card>
    </div>
  );
}
