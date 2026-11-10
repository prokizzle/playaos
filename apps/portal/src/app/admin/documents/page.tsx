import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { documents, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Button, Card } from "@playaos/ui-kit";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { FileSignature, Sparkles } from "lucide-react";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { createDocument, deleteDocument, getDocumentDownloadUrl, toggleDocumentActive } from "./actions";
import { DocumentsTable, type DocumentsTableActions } from "./documents-table";
import { UploadDocumentDialog, type UploadDocumentDialogActions } from "./upload-document-dialog";

export default async function AdminDocumentsPage() {
  const context = await requireAdminContext();
  const { orgId } = context;
  // ADR-132 (playa-0i3qp.11.14): list and upload in the scope the request resolved, never the
  // clock year. Several events this year ask the admin to choose; an unknown event is a 404.
  const scope = await getRequestEventScope(delegatedScopeActor(context, true), "manage");
  // Guard the event the page resolved, which can be the year's only event with no selection made.
  await requireEventFeatureInScope("DocumentManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Documents</h1>
        <AdminScopeUnavailable scope={scope} action="/admin/documents" feature="documents" />
      </div>
    );
  }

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
        scope.kind === "event"
          ? eq(documents.eventId, scope.event.id)
          : and(eq(documents.year, scope.year), isNull(documents.eventId)),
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

  const scopeToken = eventScopeToken(scope);
  const uploadActions: UploadDocumentDialogActions = {
    create: createDocument.bind(null, scopeToken),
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
          {/* Keyed by the scope: a draft for one event must not survive a switch to another. */}
          <UploadDocumentDialog key={scopeToken} year={scope.year} actions={uploadActions} />
        </div>
      </div>

      <Card noPadding>
        <DocumentsTable documents={transformedDocuments} actions={tableActions} />
      </Card>
    </div>
  );
}
