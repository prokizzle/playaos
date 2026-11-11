"use client";

import { useEffect, useId, useRef, useState } from "react";

import type { MemberDocumentPage } from "@playaos/api-client";
import { CheckCircle, ChevronDown, Download as DownloadIcon, Eye, FileText, Globe, Video } from "lucide-react";

import type { Result } from "./contracts";
import { classifyContent } from "./documents/classify-content";
import type { DocumentPreviewBodyProps } from "./documents/document-preview-body";
import { isExternalUrl } from "./documents/external-url";
import { SignDialog } from "./documents/sign-dialog";
import { GateNavigationContext, type OnboardingErrorContext } from "./flow-context";
import { SignedDocumentCopies, type SignedDocumentCopy } from "./signed-document-copies";

export interface MemberDocumentHubActions {
  getDownloadUrl: (filePath: string) => Promise<Result<{ url: string }>>;
  getDownloadAttachmentUrl: (filePath: string) => Promise<Result<{ url: string }>>;
  sign: (documentId: string, signatureDataUrl: string, legalName: string) => Promise<Result<{ signatureId: string }>>;
  getSignedCopyUrl: (signatureId: string) => Promise<Result<{ url: string }>>;
}
export interface MemberDocumentHubProps {
  page: MemberDocumentPage;
  loadPage: () => Promise<MemberDocumentPage>;
  actions: MemberDocumentHubActions;
  className?: string;
  renderFilePreview?: DocumentPreviewBodyProps["renderFilePreview"];
  onRefresh?: () => void;
  onError?: (error: unknown, context: OnboardingErrorContext) => void;
}
type Document = MemberDocumentPage["documents"][number];
type Resource = Pick<Document, "id" | "name" | "description" | "filePath" | "externalUrl"> & {
  htmlContent?: string | null;
};
type PastResource = MemberDocumentPage["pastYearGroups"][number]["documents"][number];

/**
 * A past year's resources split by event, in order. A year with one source needs no sub-heading;
 * with several each is headed by its event, or "General" for annual resources. Sections key on the
 * event id, so two same-named events of a year stay apart.
 */
function pastSections(documents: PastResource[]): { key: string; label: string; documents: PastResource[] }[] {
  const sections: { eventId: string | null; eventName: string | null; documents: PastResource[] }[] = [];
  for (const document of documents) {
    const eventId = document.eventId ?? null;
    const section = sections.find((entry) => entry.eventId === eventId);
    if (section) section.documents.push(document);
    else sections.push({ eventId, eventName: document.eventName ?? null, documents: [document] });
  }
  return sections.map((section) => ({
    key: section.eventId ?? "",
    label: section.eventName ?? "General",
    documents: section.documents,
  }));
}

function DocumentIcon({ document, signed = false }: { document: Resource; signed?: boolean }) {
  const Icon = signed
    ? CheckCircle
    : isExternalUrl(document.externalUrl)
      ? Globe
      : /\.(mp4|webm|ogg|mov|m4v)$/i.test(document.name)
        ? Video
        : FileText;
  return <Icon aria-hidden="true" className={`h-8 w-8 shrink-0 ${signed ? "text-success" : "text-base-content/60"}`} />;
}
function content(document: Resource) {
  return classifyContent({
    html_content: document.htmlContent,
    file_path: document.filePath,
    external_url: document.externalUrl,
  });
}
function Download({
  document,
  action,
}: {
  document: Resource;
  action: MemberDocumentHubActions["getDownloadAttachmentUrl"];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function download() {
    if (!document.filePath) return;
    setBusy(true);
    setError(null);
    try {
      const result = await action(document.filePath);
      if (!result.success) throw new Error(result.error);
      if (!isExternalUrl(result.data.url)) throw new Error("Document URL is unavailable.");
      const anchor = globalThis.document.createElement("a");
      anchor.href = result.data.url;
      anchor.rel = "noopener noreferrer";
      globalThis.document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Document could not be downloaded.");
    } finally {
      setBusy(false);
    }
  }
  if (isExternalUrl(document.externalUrl))
    return (
      <a className="btn btn-outline btn-sm" href={document.externalUrl} target="_blank" rel="noopener noreferrer">
        <Globe aria-hidden="true" className="mr-1 h-4 w-4" />
        Open
      </a>
    );
  if (!document.filePath) return null;
  return (
    <div>
      <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => void download()}>
        <DownloadIcon aria-hidden="true" className="mr-1 h-4 w-4" />
        {busy ? "Loading…" : "Download"}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
function Chooser({
  document,
  actions,
  onView,
  onClose,
}: {
  document: Resource;
  actions: MemberDocumentHubActions;
  onView: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const trigger = globalThis.document.activeElement;
    ref.current?.showModal();
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);
  const downloadable = !!document.filePath || isExternalUrl(document.externalUrl);
  return (
    <dialog ref={ref} className="modal modal-middle" aria-labelledby={titleId} onClose={onClose}>
      <div className="modal-box max-w-sm">
        <h3 id={titleId} className="font-bold text-lg">
          {document.name}
        </h3>
        <p>How do you want to open this?</p>
        <div className="mt-4 flex flex-col gap-2">
          <Download document={document} action={actions.getDownloadAttachmentUrl} />
          {content(document).kind !== "none" && (
            <button
              type="button"
              className={`btn btn-outline ${downloadable ? "hidden sm:inline-flex" : "inline-flex"}`}
              onClick={onView}
            >
              View
            </button>
          )}
        </div>
        <button type="button" className="btn btn-ghost mt-4" onClick={onClose}>
          Close
        </button>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit">close</button>
      </form>
    </dialog>
  );
}

/** Public API records and host actions; previews and signatures reuse the onboarding stack. */
export function MemberDocumentHub({
  page,
  loadPage,
  actions,
  className,
  onError,
  onRefresh,
  renderFilePreview,
}: MemberDocumentHubProps) {
  const [snapshot, setSnapshot] = useState(page);
  const [signing, setSigning] = useState<Document | null>(null);
  const [viewing, setViewing] = useState<Resource | null>(null);
  const [choosing, setChoosing] = useState<Resource | null>(null);
  const [pastOpen, setPastOpen] = useState(false);
  const [pendingSignatures, setPendingSignatures] = useState<Set<string>>(new Set());
  const [receipts, setReceipts] = useState<SignedDocumentCopy[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const latestRead = useRef(0);
  const documentCards = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    setSnapshot(page);
    setPendingSignatures(new Set());
    setReading(false);
    latestRead.current++;
  }, [page]);
  useEffect(
    () => () => {
      latestRead.current++;
    },
    [],
  );
  async function refresh() {
    const request = ++latestRead.current;
    setReading(true);
    setError(null);
    try {
      const next = await loadPage();
      if (request === latestRead.current) {
        setSnapshot(next);
        setPendingSignatures(new Set());
        onRefresh?.();
      }
      return true;
    } catch (cause) {
      if (request === latestRead.current) {
        setError("Documents could not be refreshed. Your signature is saved. Please retry loading documents.");
        onError?.(cause, { action: "MemberDocumentHub.refresh" });
      }
      return false;
    } finally {
      if (request === latestRead.current) setReading(false);
    }
  }
  async function sign(id: string, signature: string, name: string) {
    const result = await actions.sign(id, signature, name);
    if (result.success) {
      setReceipts((copies) => [
        ...copies.filter((copy) => copy.signatureId !== result.data.signatureId),
        {
          signatureId: result.data.signatureId,
          name: snapshot.documents.find((document) => document.id === id)?.name ?? "Document",
        },
      ]);
      // Retain a write receipt without claiming canonical signature completion.
      setPendingSignatures((pending) => new Set([...pending, id]));
      await refresh();
    }
    return result;
  }
  const required = snapshot.documents.filter((document) => document.documentType === "required");
  const resources = snapshot.documents.filter((document) => document.documentType === "resource");
  const copies = [
    ...new Map(
      [
        ...snapshot.documents
          .filter((document) => document.isSigned && document.signatureId)
          .map((document) => ({ signatureId: document.signatureId ?? "", name: document.name })),
        ...receipts,
      ].map((copy) => [copy.signatureId, copy]),
    ).values(),
  ];
  function resourceCard(document: Resource) {
    return (
      <article
        key={document.id}
        className="card bg-base-100 shadow"
        tabIndex={-1}
        aria-label={document.name}
        ref={(element) => {
          if (element) documentCards.current.set(document.id, element);
          else documentCards.current.delete(document.id);
        }}
      >
        <div className="card-body gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <DocumentIcon document={document} />
            <div className="min-w-0">
              <h3 className="truncate font-medium">{document.name}</h3>
              {document.description && <p className="truncate text-base-content/60 text-sm">{document.description}</p>}
            </div>
          </div>
          {content(document).kind !== "none" && (
            <button
              type="button"
              className="btn btn-outline btn-sm w-full sm:w-auto"
              onClick={() => setChoosing(document)}
            >
              <DownloadIcon aria-hidden="true" className="mr-1 h-4 w-4" />
              Open
            </button>
          )}
        </div>
      </article>
    );
  }
  return (
    <GateNavigationContext.Provider
      value={{
        refresh,
        year: 0,
        campName: "camp",
        titles: {},
        descriptions: {},
        reportError: (cause, context) => onError?.(cause, context),
      }}
    >
      <div className={className} aria-busy={reading}>
        <div className="space-y-8">
          {error && (
            <div role="alert">
              <p>{error}</p>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={reading}
                onClick={() => void refresh()}
              >
                Retry loading documents
              </button>
            </div>
          )}
          <section aria-label="Required Documents">
            <h2 className="mb-4 font-semibold text-lg">Required Documents</h2>
            {required.some((document) => !document.isSigned) && (
              <p className="mb-4 rounded-lg border border-yellow-200 bg-yellow-50 p-4 font-medium text-sm dark:border-yellow-800 dark:bg-yellow-900/20">
                You have {required.filter((document) => !document.isSigned).length} document(s) pending signature.
              </p>
            )}
            {required.length === 0 && (
              <div className="rounded-lg border border-base-300 border-dashed p-4 text-center sm:p-8">
                <FileText aria-hidden="true" className="mx-auto mb-2 h-8 w-8 text-base-content/30" />
                <p className="text-base-content/50 text-sm">Required documents for this year are coming soon.</p>
              </div>
            )}
            <div className="grid gap-4">
              {required.map((document) => (
                <article
                  key={document.id}
                  className="card bg-base-100 shadow"
                  tabIndex={-1}
                  aria-label={document.name}
                  ref={(element) => {
                    if (element) documentCards.current.set(document.id, element);
                    else documentCards.current.delete(document.id);
                  }}
                >
                  <div className="card-body gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                      <DocumentIcon document={document} signed={document.isSigned} />
                      <div className="min-w-0">
                        <h3 className="truncate font-medium">{document.name}</h3>
                        {document.description && (
                          <p className="truncate text-base-content/60 text-sm">{document.description}</p>
                        )}
                        {document.deadline && (
                          <p className="text-base-content/60 text-xs">
                            Due: {new Date(document.deadline).toLocaleDateString()}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Download document={document} action={actions.getDownloadAttachmentUrl} />
                      {content(document).kind !== "none" && (
                        <button
                          type="button"
                          className={`btn btn-outline btn-sm ${document.filePath || isExternalUrl(document.externalUrl) ? "hidden sm:inline-flex" : ""}`}
                          onClick={() => setViewing(document)}
                        >
                          <Eye aria-hidden="true" className="mr-1 h-4 w-4" />
                          View
                        </button>
                      )}
                      {document.isSigned ? (
                        <span className="badge badge-primary">Signed</span>
                      ) : pendingSignatures.has(document.id) ? (
                        <span role="status">Signature saved; checking status</span>
                      ) : (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => setSigning(document)}>
                          Sign Now
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
          <SignedDocumentCopies copies={copies} getSignedCopyUrl={actions.getSignedCopyUrl} />
          <section aria-label="Resources">
            <h2 className="mb-4 font-semibold text-lg">Resources</h2>
            {resources.length === 0 ? (
              <div className="rounded-lg border border-base-300 border-dashed p-4 text-center sm:p-8">
                <FileText aria-hidden="true" className="mx-auto mb-2 h-8 w-8 text-base-content/30" />
                <p className="text-base-content/50 text-sm">
                  Resources like the camp manual will be posted here when available.
                </p>
              </div>
            ) : (
              <div className="grid gap-4">{resources.map(resourceCard)}</div>
            )}
          </section>
          {snapshot.pastYearGroups.length > 0 && (
            <section>
              <button
                type="button"
                className="mb-4 flex items-center gap-2 text-base-content/60 hover:text-base-content"
                aria-expanded={pastOpen}
                onClick={() => setPastOpen(!pastOpen)}
              >
                <ChevronDown
                  aria-hidden="true"
                  className={`h-4 w-4 transition-transform ${pastOpen ? "rotate-0" : "-rotate-90"}`}
                />
                <span className="font-semibold text-lg">Past Years</span>
              </button>
              {pastOpen &&
                snapshot.pastYearGroups.map((group) => (
                  <div key={group.year}>
                    <h3 className="my-2 font-medium">{group.year}</h3>
                    {pastSections(group.documents).map((section, _, sections) => (
                      <div key={section.key} className={sections.length > 1 ? "mb-3" : undefined}>
                        {sections.length > 1 && <h4 className="mb-1 text-base-content/60 text-sm">{section.label}</h4>}
                        <div className="grid gap-2">{section.documents.map(resourceCard)}</div>
                      </div>
                    ))}
                  </div>
                ))}
            </section>
          )}
        </div>
        {signing && (
          <SignDialog
            focusFallback={() => documentCards.current.get(signing.id) ?? null}
            renderFilePreview={renderFilePreview}
            key={signing.id}
            document={{ ...signing, content: content(signing) }}
            open
            onOpenChange={(open) => {
              if (!open) setSigning(null);
            }}
            actions={{ sign }}
            defaultLegalName={snapshot.defaultLegalName}
            getDownloadUrl={actions.getDownloadUrl}
            getSignedCopyUrl={actions.getSignedCopyUrl}
          />
        )}
        {viewing && (
          <SignDialog
            focusFallback={() => documentCards.current.get(viewing.id) ?? null}
            renderFilePreview={renderFilePreview}
            key={viewing.id}
            document={{ ...viewing, content: content(viewing) }}
            open
            onOpenChange={(open) => {
              if (!open) setViewing(null);
            }}
            readOnly
            getDownloadUrl={actions.getDownloadUrl}
          />
        )}
        {choosing && (
          <Chooser
            document={choosing}
            actions={actions}
            onClose={() => setChoosing(null)}
            onView={() => {
              setViewing(choosing);
              setChoosing(null);
            }}
          />
        )}
      </div>
    </GateNavigationContext.Provider>
  );
}
