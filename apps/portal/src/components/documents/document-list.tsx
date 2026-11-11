"use client";

import type { WaiverVars } from "@playa-os/portal-data/waivers/interpolate";

import { DocumentViewerDialog } from "./document-viewer-dialog";
import { PastYearGroupsSection } from "./past-year-groups-section";
import { PreviewDocumentDialog } from "./preview-document-dialog";
import { RequiredDocumentsSection } from "./required-documents-section";
import { ResourceDocumentsSection } from "./resource-documents-section";
import { SignDocumentDialog, type SignDocumentDialogActions } from "./sign-document-dialog";
import type { Document, PastYearGroup } from "./types";
import { useDocumentDialogs } from "./use-document-dialogs";

export interface DocumentListActions {
  getDownloadUrl: (filePath: string) => Promise<{ url?: string; error?: string }>;
  sign: SignDocumentDialogActions["sign"];
}

/** `vars` with the document's own waiver year, so the dialog shows what its signed PDF will. */
export function documentVars(vars: WaiverVars | undefined, document: Document): WaiverVars | undefined {
  if (!vars || document.waiver_year == null) return vars;
  return { ...vars, eventYear: document.waiver_year };
}

interface DocumentListProps {
  requiredDocuments: Document[];
  resourceDocuments: Document[];
  pastYearGroups?: PastYearGroup[];
  signerName: string;
  /** Real values for waiver {{campName}}/{{eventYear}} placeholders. */
  vars?: WaiverVars;
  actions: DocumentListActions;
}

export function DocumentList({
  requiredDocuments,
  resourceDocuments,
  pastYearGroups,
  signerName,
  vars,
  actions,
}: DocumentListProps) {
  const dialogs = useDocumentDialogs();

  return (
    <div className="space-y-8">
      <RequiredDocumentsSection
        documents={requiredDocuments}
        onView={dialogs.openView}
        onPreview={dialogs.openPreview}
        onSign={dialogs.openSign}
      />

      <ResourceDocumentsSection
        documents={resourceDocuments}
        onView={dialogs.openView}
        onPreview={dialogs.openPreview}
      />

      {pastYearGroups && pastYearGroups.length > 0 && (
        <PastYearGroupsSection
          groups={pastYearGroups}
          open={dialogs.pastYearOpen}
          onToggle={dialogs.togglePastYear}
          onView={dialogs.openView}
          onPreview={dialogs.openPreview}
        />
      )}

      {dialogs.signingDoc && (
        <SignDocumentDialog
          document={dialogs.signingDoc}
          signerName={signerName}
          vars={documentVars(vars, dialogs.signingDoc)}
          open={!!dialogs.signingDoc}
          onOpenChange={(open) => !open && dialogs.closeSign()}
          actions={{ sign: actions.sign }}
        />
      )}

      {dialogs.viewingDoc?.file_path && (
        <DocumentViewerDialog
          filePath={dialogs.viewingDoc.file_path}
          fileName={dialogs.viewingDoc.name}
          open={!!dialogs.viewingDoc}
          onOpenChange={(open) => !open && dialogs.closeView()}
          getDownloadUrl={actions.getDownloadUrl}
          signedDocumentId={dialogs.viewingDoc.is_signed && dialogs.viewingDoc.id ? dialogs.viewingDoc.id : null}
          signedSignatureId={dialogs.viewingDoc.is_signed ? (dialogs.viewingDoc.signature_id ?? null) : null}
        />
      )}

      {dialogs.previewDoc?.content && (
        <PreviewDocumentDialog
          name={dialogs.previewDoc.name}
          content={dialogs.previewDoc.content}
          vars={documentVars(vars, dialogs.previewDoc)}
          open={!!dialogs.previewDoc}
          onOpenChange={(open) => !open && dialogs.closePreview()}
        />
      )}
    </div>
  );
}
