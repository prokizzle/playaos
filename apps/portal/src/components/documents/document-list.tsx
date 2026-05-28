"use client";

import { useState } from "react";

import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { Button } from "@playaos/ui-kit";
import { CheckCircle, ChevronDown, Eye, FileText, Video } from "lucide-react";

import { DocumentViewerDialog } from "./document-viewer-dialog";
import { PreviewDocumentDialog } from "./preview-document-dialog";
import { SignDocumentDialog, type SignDocumentDialogActions } from "./sign-document-dialog";

export interface DocumentListActions {
  getDownloadUrl: (filePath: string) => Promise<{ url?: string; error?: string }>;
  sign: SignDocumentDialogActions["sign"];
}

interface Document {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  file_path: string | null;
  content?: WaiverContent | null;
  is_signed: boolean;
  signed_at: string | null;
  requires_esignature?: boolean;
  signed_pdf_path?: string | null;
}

interface PastYearGroup {
  year: number;
  documents: { id: string; name: string; description: string | null; file_path: string | null }[];
}

interface DocumentListProps {
  requiredDocuments: Document[];
  resourceDocuments: Document[];
  pastYearGroups?: PastYearGroup[];
  signerName: string;
  actions: DocumentListActions;
}

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);

function isVideoFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase();
  return !!ext && VIDEO_EXTENSIONS.has(ext);
}

function DocumentIcon({ name, className }: { name: string; className?: string }) {
  return isVideoFile(name) ? <Video className={className} /> : <FileText className={className} />;
}

export function DocumentList({
  requiredDocuments,
  resourceDocuments,
  pastYearGroups,
  signerName,
  actions,
}: DocumentListProps) {
  const [signingDoc, setSigningDoc] = useState<Document | null>(null);
  const [viewingDoc, setViewingDoc] = useState<Document | null>(null);
  const [previewDoc, setPreviewDoc] = useState<Document | null>(null);
  const [pastYearOpen, setPastYearOpen] = useState(false);

  // Actions for the sign dialog
  const signDialogActions: SignDocumentDialogActions = {
    sign: actions.sign,
  };

  const unsignedRequired = requiredDocuments.filter((d) => !d.is_signed);

  return (
    <div className="space-y-8">
      {/* Required Documents */}
      <div>
        <h2 className="mb-4 font-semibold text-lg">Required Documents</h2>

        {unsignedRequired.length > 0 && (
          <div className="mb-4 rounded-lg border border-yellow-200 bg-yellow-50 p-4 dark:border-yellow-800 dark:bg-yellow-900/20">
            <p className="font-medium text-sm">You have {unsignedRequired.length} document(s) pending signature.</p>
          </div>
        )}

        {requiredDocuments.length === 0 ? (
          <div className="rounded-lg border border-base-300 border-dashed p-8 text-center">
            <FileText className="mx-auto mb-2 h-8 w-8 text-base-content/30" />
            <p className="text-base-content/50 text-sm">Required documents for this year are coming soon.</p>
          </div>
        ) : (
          <div className="grid gap-4">
            {requiredDocuments.map((doc) => (
              <div key={doc.id} className="card bg-base-100 shadow-sm">
                <div className="card-body flex-row items-center justify-between p-4">
                  <div className="flex items-center gap-4">
                    {doc.is_signed ? (
                      <CheckCircle className="h-8 w-8 text-success" />
                    ) : (
                      <DocumentIcon name={doc.name} className="h-8 w-8 text-base-content/60" />
                    )}
                    <div>
                      <p className="font-medium">{doc.name}</p>
                      {doc.description && <p className="text-base-content/60 text-sm">{doc.description}</p>}
                      {doc.deadline && (
                        <p className="text-base-content/60 text-xs">
                          Due: {new Date(doc.deadline).toLocaleDateString()}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {doc.file_path && (
                      <Button variant="outline" size="sm" onClick={() => setViewingDoc(doc)}>
                        <Eye className="mr-1 h-4 w-4" />
                        View
                      </Button>
                    )}

                    {doc.content && !doc.file_path && (
                      <Button variant="outline" size="sm" onClick={() => setPreviewDoc(doc)}>
                        <Eye className="mr-1 h-4 w-4" />
                        View
                      </Button>
                    )}

                    {doc.is_signed ? (
                      doc.requires_esignature && doc.signed_pdf_path === null ? (
                        <span className="badge badge-warning" title="Your signed PDF is being generated">
                          Generating PDF...
                        </span>
                      ) : (
                        <span className="badge badge-primary">Signed</span>
                      )
                    ) : (
                      <Button variant="primary" size="sm" onClick={() => setSigningDoc(doc)}>
                        Sign Now
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Resource Documents */}
      <div>
        <h2 className="mb-4 font-semibold text-lg">Resources</h2>
        {resourceDocuments.length === 0 ? (
          <div className="rounded-lg border border-base-300 border-dashed p-8 text-center">
            <FileText className="mx-auto mb-2 h-8 w-8 text-base-content/30" />
            <p className="text-base-content/50 text-sm">
              Resources like the camp manual will be posted here when available.
            </p>
          </div>
        ) : (
          <div className="grid gap-4">
            {resourceDocuments.map((doc) => (
              <div key={doc.id} className="card bg-base-100 shadow-sm">
                <div className="card-body flex-row items-center justify-between p-4">
                  <div className="flex items-center gap-4">
                    <DocumentIcon name={doc.name} className="h-8 w-8 text-base-content/60" />
                    <div>
                      <p className="font-medium">{doc.name}</p>
                      {doc.description && <p className="text-base-content/60 text-sm">{doc.description}</p>}
                    </div>
                  </div>

                  {doc.file_path && (
                    <Button variant="outline" size="sm" onClick={() => setViewingDoc(doc)}>
                      <Eye className="mr-1 h-4 w-4" />
                      View
                    </Button>
                  )}

                  {doc.content && !doc.file_path && (
                    <Button variant="outline" size="sm" onClick={() => setPreviewDoc(doc)}>
                      <Eye className="mr-1 h-4 w-4" />
                      View
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Past Year Documents */}
      {pastYearGroups && pastYearGroups.length > 0 && (
        <div>
          <button
            type="button"
            className="mb-4 flex items-center gap-2 text-base-content/60 hover:text-base-content"
            onClick={() => setPastYearOpen(!pastYearOpen)}
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${pastYearOpen ? "rotate-0" : "-rotate-90"}`} />
            <h2 className="font-semibold text-lg">Past Years</h2>
          </button>
          {pastYearOpen &&
            pastYearGroups.map((group) => (
              <div key={group.year} className="mb-4">
                <h3 className="mb-2 font-medium text-base-content/50 text-sm">{group.year}</h3>
                <div className="grid gap-2">
                  {group.documents.map((doc) => (
                    <div key={doc.id} className="card border border-base-200 bg-base-100/50">
                      <div className="card-body flex-row items-center justify-between p-3">
                        <div className="flex items-center gap-3">
                          <DocumentIcon name={doc.name} className="h-6 w-6 text-base-content/40" />
                          <div>
                            <p className="text-base-content/70 text-sm">{doc.name}</p>
                            {doc.description && <p className="text-base-content/40 text-xs">{doc.description}</p>}
                          </div>
                        </div>
                        {doc.file_path && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setViewingDoc({
                                ...doc,
                                document_type: "resource",
                                deadline: null,
                                is_signed: false,
                                signed_at: null,
                              })
                            }
                          >
                            <Eye className="mr-1 h-4 w-4" />
                            View
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
        </div>
      )}

      {signingDoc && (
        <SignDocumentDialog
          document={signingDoc}
          signerName={signerName}
          open={!!signingDoc}
          onOpenChange={(open) => !open && setSigningDoc(null)}
          actions={signDialogActions}
        />
      )}

      {viewingDoc?.file_path && (
        <DocumentViewerDialog
          filePath={viewingDoc.file_path}
          fileName={viewingDoc.name}
          open={!!viewingDoc}
          onOpenChange={(open) => !open && setViewingDoc(null)}
          getDownloadUrl={actions.getDownloadUrl}
          signedDocumentId={viewingDoc.is_signed && viewingDoc.id ? viewingDoc.id : null}
        />
      )}

      {previewDoc?.content && (
        <PreviewDocumentDialog
          name={previewDoc.name}
          content={previewDoc.content}
          open={!!previewDoc}
          onOpenChange={(open) => !open && setPreviewDoc(null)}
        />
      )}
    </div>
  );
}
