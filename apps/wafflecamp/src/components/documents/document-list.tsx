"use client";

import { useEffect, useRef, useState } from "react";

import { CheckCircle, ChevronDown, Download, Eye, FileText, Globe, Video } from "lucide-react";

import { classifyContent } from "@/lib/documents/classify-content";
import { hasHtmlContent } from "@/lib/documents/contract-html";
import { isExternalUrl } from "@/lib/documents/external-url";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

import { DocumentViewerDialog } from "./document-viewer-dialog";
import { SignDialog, type SignDialogActions } from "./sign-dialog";

export interface DocumentListActions {
  getDownloadUrl: (filePath: string) => Promise<Result<{ url: string }>>;
  /** Signed URL that forces a download (Content-Disposition: attachment). */
  getDownloadAttachmentUrl: (filePath: string) => Promise<Result<{ url: string }>>;
  sign: (documentId: string, signatureDataUrl: string, legalName: string) => Promise<Result<{ signatureId: string }>>;
  getSignedCopyUrl: (signatureId: string) => Promise<Result<{ url: string }>>;
}

interface Document {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  file_path: string | null;
  external_url?: string | null;
  html_content?: string | null;
  is_signed: boolean;
  signed_at: string | null;
  signature_id: string | null;
}

interface PastYearGroup {
  year: number;
  documents: {
    id: string;
    name: string;
    description: string | null;
    file_path: string | null;
    external_url?: string | null;
  }[];
}

interface DocumentListProps {
  requiredDocuments: Document[];
  resourceDocuments: Document[];
  pastYearGroups?: PastYearGroup[];
  actions: DocumentListActions;
  defaultLegalName?: string;
}

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);

function isVideoFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase();
  return !!ext && VIDEO_EXTENSIONS.has(ext);
}

function DocumentIcon({
  name,
  externalUrl,
  className,
}: {
  name: string;
  externalUrl?: string | null;
  className?: string;
}) {
  if (isExternalUrl(externalUrl)) return <Globe className={className} />;
  return isVideoFile(name) ? <Video className={className} /> : <FileText className={className} />;
}

function ViewSignedCopyButton({
  signatureId,
  getSignedCopyUrl,
}: {
  signatureId: string;
  getSignedCopyUrl: (id: string) => Promise<Result<{ url: string }>>;
}) {
  const [loading, setLoading] = useState(false);

  async function handleClick() {
    setLoading(true);
    try {
      const result = await getSignedCopyUrl(signatureId);
      if (result.success) {
        window.open(result.data.url, "_blank", "noopener,noreferrer");
      } else {
        logError(new Error(result.error), { action: "ViewSignedCopyButton.click", extra: { signatureId } });
      }
    } catch (e) {
      logError(e, { action: "ViewSignedCopyButton.click" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <button type="button" className="btn btn-ghost btn-sm" onClick={handleClick} disabled={loading}>
      {loading ? <span className="loading loading-spinner loading-xs" /> : <Download className="h-4 w-4" />}
      View Copy
    </button>
  );
}

/**
 * Direct download for a document. For storage files it fetches a signed
 * attachment URL (forces save, not inline view) and triggers the download; for
 * external URLs it opens the original. Always available — on mobile it's the
 * only way to open a document since the inline viewer is desktop-only.
 */
function DownloadButton({
  filePath,
  externalUrl,
  getDownloadAttachmentUrl,
  className = "btn btn-outline btn-sm",
  onDone,
}: {
  filePath: string | null;
  externalUrl?: string | null;
  getDownloadAttachmentUrl: (filePath: string) => Promise<Result<{ url: string }>>;
  className?: string;
  /** Called after the download is triggered / external link opened. */
  onDone?: () => void;
}) {
  const [loading, setLoading] = useState(false);

  if (isExternalUrl(externalUrl)) {
    return (
      <a
        href={externalUrl ?? undefined}
        className={className}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onDone}
      >
        <Globe className="mr-1 h-4 w-4" />
        Open
      </a>
    );
  }

  if (!filePath) return null;
  const path = filePath;

  async function handleClick() {
    setLoading(true);
    try {
      const result = await getDownloadAttachmentUrl(path);
      if (result.success) {
        // Firefox only triggers a programmatic download when the anchor is in
        // the document, so append it before clicking and remove it after.
        const anchor = globalThis.document.createElement("a");
        anchor.href = result.data.url;
        anchor.rel = "noopener noreferrer";
        globalThis.document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        onDone?.();
      } else {
        logError(new Error(result.error), { action: "DownloadButton.click", extra: { filePath: path } });
      }
    } catch (e) {
      logError(e, { action: "DownloadButton.click" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <button type="button" className={className} onClick={handleClick} disabled={loading}>
      {loading ? <span className="loading loading-spinner loading-xs" /> : <Download className="mr-1 h-4 w-4" />}
      Download
    </button>
  );
}

/**
 * Chooser shown when a member clicks a reference document. Download is the
 * primary action; View opens the inline viewer and is desktop-only (hidden on
 * mobile), so on phones the only way to open a document is to download it.
 */
function DocumentChooserDialog({
  doc,
  open,
  onOpenChange,
  onView,
  getDownloadAttachmentUrl,
}: {
  doc: { name: string; file_path: string | null; external_url?: string | null; html_content?: string | null } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onView: () => void;
  getDownloadAttachmentUrl: (filePath: string) => Promise<Result<{ url: string }>>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (!doc) return null;

  const canDownload = !!doc.file_path || isExternalUrl(doc.external_url);
  const canView = canDownload || hasHtmlContent(doc);

  return (
    <dialog ref={dialogRef} className="modal modal-middle" aria-modal="true" onClose={() => onOpenChange(false)}>
      <div className="modal-box w-11/12 max-w-sm">
        <h3 className="truncate font-bold text-lg">{doc.name}</h3>
        <p className="mt-1 text-base-content/60 text-sm">How do you want to open this?</p>

        <div className="mt-4 flex flex-col gap-2">
          {canDownload && (
            <DownloadButton
              filePath={doc.file_path}
              externalUrl={doc.external_url}
              getDownloadAttachmentUrl={getDownloadAttachmentUrl}
              className="btn btn-primary w-full"
              onDone={() => onOpenChange(false)}
            />
          )}

          {/* Inline viewer is desktop-only when a download alternative exists; for
              HTML-only docs (nothing to download) View stays the mobile read path. */}
          {canView && (
            <button
              type="button"
              className={`btn btn-outline w-full ${canDownload ? "hidden sm:inline-flex" : "inline-flex"}`}
              onClick={onView}
            >
              <Eye className="mr-1 h-4 w-4" />
              View
            </button>
          )}
        </div>

        <div className="modal-action">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenChange(false)}>
            Close
          </button>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit">close</button>
      </form>
    </dialog>
  );
}

export function DocumentList({
  requiredDocuments,
  resourceDocuments,
  pastYearGroups,
  actions,
  defaultLegalName,
}: DocumentListProps) {
  const [signingDoc, setSigningDoc] = useState<Document | null>(null);
  const [viewingDoc, setViewingDoc] = useState<Document | null>(null);
  const [choosingDoc, setChoosingDoc] = useState<Document | null>(null);
  const [pastYearOpen, setPastYearOpen] = useState(false);

  const signDialogActions: SignDialogActions = {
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
          <div className="rounded-lg border border-base-300 border-dashed p-4 text-center sm:p-8">
            <FileText className="mx-auto mb-2 h-8 w-8 text-base-content/30" />
            <p className="text-base-content/50 text-sm">Required documents for this year are coming soon.</p>
          </div>
        ) : (
          <div className="grid gap-4">
            {requiredDocuments.map((doc) => (
              <div key={doc.id} className="card bg-base-100 shadow">
                <div className="card-body flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                  <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                    {doc.is_signed ? (
                      <CheckCircle className="h-8 w-8 shrink-0 text-green-600" />
                    ) : (
                      <DocumentIcon
                        name={doc.name}
                        externalUrl={doc.external_url}
                        className="h-8 w-8 shrink-0 text-base-content/60"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium">{doc.name}</p>
                      {doc.description && <p className="truncate text-base-content/60 text-sm">{doc.description}</p>}
                      {doc.deadline && (
                        <p className="text-base-content/60 text-xs">
                          Due: {new Date(doc.deadline).toLocaleDateString()}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                    {(doc.file_path || isExternalUrl(doc.external_url)) && (
                      <DownloadButton
                        filePath={doc.file_path}
                        externalUrl={doc.external_url}
                        getDownloadAttachmentUrl={actions.getDownloadAttachmentUrl}
                      />
                    )}

                    {/* View is desktop-only when the doc is downloadable; HTML-only
                        docs keep View on mobile as their only read path. */}
                    {(doc.file_path || isExternalUrl(doc.external_url) || hasHtmlContent(doc)) && (
                      <button
                        type="button"
                        className={`btn btn-outline btn-sm ${
                          doc.file_path || isExternalUrl(doc.external_url) ? "hidden sm:inline-flex" : ""
                        }`}
                        onClick={() => setViewingDoc(doc)}
                      >
                        <Eye className="mr-1 h-4 w-4" />
                        View
                      </button>
                    )}

                    {doc.is_signed && doc.signature_id && (
                      <ViewSignedCopyButton
                        signatureId={doc.signature_id}
                        getSignedCopyUrl={actions.getSignedCopyUrl}
                      />
                    )}

                    {doc.is_signed ? (
                      <span className="badge badge-primary">Signed</span>
                    ) : (
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => setSigningDoc(doc)}>
                        Sign Now
                      </button>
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
          <div className="rounded-lg border border-base-300 border-dashed p-4 text-center sm:p-8">
            <FileText className="mx-auto mb-2 h-8 w-8 text-base-content/30" />
            <p className="text-base-content/50 text-sm">
              Resources like the camp manual will be posted here when available.
            </p>
          </div>
        ) : (
          <div className="grid gap-4">
            {resourceDocuments.map((doc) => (
              <div key={doc.id} className="card bg-base-100 shadow">
                <div className="card-body flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                  <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                    <DocumentIcon
                      name={doc.name}
                      externalUrl={doc.external_url}
                      className="h-8 w-8 shrink-0 text-base-content/60"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{doc.name}</p>
                      {doc.description && <p className="truncate text-base-content/60 text-sm">{doc.description}</p>}
                    </div>
                  </div>

                  {(doc.file_path || isExternalUrl(doc.external_url)) && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm w-full sm:w-auto"
                      onClick={() => setChoosingDoc(doc)}
                    >
                      <Download className="mr-1 h-4 w-4" />
                      Open
                    </button>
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
                      <div className="card-body flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-center gap-3">
                          <DocumentIcon
                            name={doc.name}
                            externalUrl={doc.external_url}
                            className="h-6 w-6 shrink-0 text-base-content/40"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-base-content/70 text-sm">{doc.name}</p>
                            {doc.description && (
                              <p className="truncate text-base-content/40 text-xs">{doc.description}</p>
                            )}
                          </div>
                        </div>
                        {(doc.file_path || isExternalUrl(doc.external_url)) && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm w-full sm:w-auto"
                            onClick={() =>
                              setChoosingDoc({
                                ...doc,
                                document_type: "resource",
                                deadline: null,
                                is_signed: false,
                                signed_at: null,
                                signature_id: null,
                              })
                            }
                          >
                            <Download className="mr-1 h-4 w-4" />
                            Open
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Sign dialog — unified for all content types */}
      {signingDoc && !signingDoc.is_signed && (
        <SignDialog
          document={{
            id: signingDoc.id,
            name: signingDoc.name,
            description: signingDoc.description,
            content: classifyContent({
              html_content: signingDoc.html_content,
              file_path: signingDoc.file_path,
              external_url: signingDoc.external_url,
            }),
          }}
          open={!!signingDoc}
          onOpenChange={(open) => !open && setSigningDoc(null)}
          actions={signDialogActions}
          getDownloadUrl={actions.getDownloadUrl}
          defaultLegalName={defaultLegalName}
          getSignedCopyUrl={actions.getSignedCopyUrl}
        />
      )}

      {/* View dialog — read-only for HTML contracts */}
      {viewingDoc && hasHtmlContent(viewingDoc) && (
        <SignDialog
          document={{
            id: viewingDoc.id,
            name: viewingDoc.name,
            description: viewingDoc.description,
            content: classifyContent({
              html_content: viewingDoc.html_content,
              file_path: viewingDoc.file_path,
              external_url: viewingDoc.external_url,
            }),
          }}
          open={!!viewingDoc}
          onOpenChange={(open) => !open && setViewingDoc(null)}
          readOnly
        />
      )}

      {/* View dialog — file/external preview viewer */}
      {viewingDoc &&
        !hasHtmlContent(viewingDoc) &&
        (viewingDoc.file_path || isExternalUrl(viewingDoc.external_url)) && (
          <DocumentViewerDialog
            filePath={viewingDoc.file_path}
            fileName={viewingDoc.name}
            open={!!viewingDoc}
            onOpenChange={(open) => !open && setViewingDoc(null)}
            getDownloadUrl={actions.getDownloadUrl}
            externalUrl={viewingDoc.external_url}
          />
        )}

      {/* Chooser dialog — Download (default) or View (desktop only) */}
      <DocumentChooserDialog
        doc={choosingDoc}
        open={!!choosingDoc}
        onOpenChange={(open) => !open && setChoosingDoc(null)}
        onView={() => {
          const doc = choosingDoc;
          setChoosingDoc(null);
          setViewingDoc(doc);
        }}
        getDownloadAttachmentUrl={actions.getDownloadAttachmentUrl}
      />
    </div>
  );
}
