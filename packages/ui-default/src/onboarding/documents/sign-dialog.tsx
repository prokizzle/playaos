"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { CheckCircle, Download } from "lucide-react";

import type { Result } from "../contracts";
import { useOnboardingNavigation } from "../flow-context";
import { getCurrentDateInputValue, sanitizeContractHtml } from "./contract-html";
import { DocumentPreviewBody, type DocumentPreviewBodyProps } from "./document-preview-body";
import { isExternalUrl } from "./external-url";
import { SignatureFormFields } from "./signature-form-fields";
import type { DocumentContent } from "./types";

export interface SignDialogActions {
  readonly sign: (
    documentId: string,
    signatureDataUrl: string,
    legalName: string,
  ) => Promise<Result<{ signatureId: string }>>;
}

export interface SignDialogProps {
  /** Used when the original trigger was replaced after a successful write. */
  readonly focusFallback?: () => HTMLElement | null;
  readonly renderFilePreview?: DocumentPreviewBodyProps["renderFilePreview"];
  readonly document: {
    readonly id: string;
    readonly name: string;
    readonly description: string | null;
    readonly content: DocumentContent;
  };
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly actions?: SignDialogActions;
  readonly readOnly?: boolean;
  readonly defaultLegalName?: string;
  readonly getSignedCopyUrl?: (signatureId: string) => Promise<Result<{ url: string }>>;
  readonly getDownloadUrl?: (filePath: string) => Promise<Result<{ url: string }>>;
}

function isWideLayout(kind: DocumentContent["kind"]): boolean {
  return kind === "html" || kind === "file" || kind === "external";
}

export function SignDialog({
  document,
  open,
  focusFallback,
  renderFilePreview,
  onOpenChange,
  actions,
  readOnly = false,
  defaultLegalName,
  getSignedCopyUrl,
  getDownloadUrl,
}: SignDialogProps) {
  const { reportError: logError } = useOnboardingNavigation();
  const titleId = useId();
  const [legalName, setLegalName] = useState(defaultLegalName ?? "");
  const [signedState, setSignedState] = useState<{ signatureId: string; signedAt: string } | null>(null);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [signedCopyUrl, setSignedCopyUrl] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingDate, setSigningDate] = useState(() => getCurrentDateInputValue());
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerElementRef = useRef<HTMLElement | null>(null);
  const focusFallbackRef = useRef(focusFallback);
  focusFallbackRef.current = focusFallback;

  const { content } = document;
  const wide = isWideLayout(content.kind);
  const previewKey = `${document.id}:${content.kind === "file" ? content.filePath : content.kind}`;
  const [filePreview, setFilePreview] = useState<{ key: string; url: string | null } | null>(null);
  const handlePreviewUrlChange = useCallback(
    (url: string | null) => {
      setFilePreview({ key: previewKey, url });
    },
    [previewKey],
  );
  const previewReady =
    content.kind === "file"
      ? open && filePreview?.key === previewKey && !!filePreview.url
      : content.kind !== "external" || isExternalUrl(content.externalUrl);

  const sanitizedHtml = useMemo(
    () => (content.kind === "html" ? sanitizeContractHtml(content.htmlContent) : ""),
    [content],
  );

  const fallbackGetDownloadUrl = useCallback(
    async (_filePath: string): Promise<Result<{ url: string }>> =>
      Promise.resolve({ success: false, error: "Download is not available for this document." }),
    [],
  );
  const resolvedGetDownloadUrl = getDownloadUrl ?? fallbackGetDownloadUrl;

  const restoreTriggerFocus = useCallback(() => {
    const triggerElement = triggerElementRef.current;
    if (triggerElement?.isConnected) {
      triggerElement.focus();
    } else {
      const fallback = focusFallbackRef.current?.();
      if (fallback?.isConnected) fallback.focus();
    }
  }, []);

  useEffect(() => {
    if (open) {
      setLegalName(defaultLegalName ?? "");
      setSigningDate(getCurrentDateInputValue());
      if (!dialogRef.current?.open) {
        triggerElementRef.current =
          globalThis.document.activeElement instanceof HTMLElement ? globalThis.document.activeElement : null;
        dialogRef.current?.showModal();
      }
    } else {
      if (dialogRef.current?.open) {
        dialogRef.current.close();
      }
      restoreTriggerFocus();
    }
  }, [open, defaultLegalName, restoreTriggerFocus]);

  useEffect(() => () => restoreTriggerFocus(), [restoreTriggerFocus]);

  function resetState() {
    setSignedCopyUrl(null);
    setLegalName("");
    setSignatureDataUrl(null);
    setAgreed(false);
    setError(null);
    setLoading(false);
    setSignedState(null);
    setFilePreview(null);
    setSigningDate(getCurrentDateInputValue());
  }

  function handleClose(force = false) {
    if (loading && !force) {
      return;
    }

    onOpenChange(false);
    resetState();
  }

  async function handleSign() {
    if (!previewReady || readOnly || !actions || !signatureDataUrl || !legalName.trim() || !agreed) return;

    setLoading(true);
    setError(null);

    try {
      const result = await actions.sign(document.id, signatureDataUrl, legalName.trim());
      if (!result.success) {
        setError(result.error);
      } else {
        setSignedState({
          signatureId: result.data.signatureId,
          signedAt: new Date().toLocaleDateString("en-US", { dateStyle: "long" }),
        });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to sign document";
      setError(message);
      logError(e, { action: "SignDialog.sign", extra: { documentId: document.id } });
    } finally {
      setLoading(false);
    }
  }

  const canSign = previewReady && !!actions && !!signatureDataUrl && legalName.trim().length > 0 && agreed;

  const signButtonLabel = content.kind === "html" ? "Sign contract" : "Sign document";

  async function handleDownloadSignedCopy() {
    if (!signedState || !getSignedCopyUrl) return;
    setSignedCopyUrl(null);
    try {
      const result = await getSignedCopyUrl(signedState.signatureId);
      if (result.success && isExternalUrl(result.data.url)) {
        setSignedCopyUrl(result.data.url);
      } else {
        logError(new Error(result.success ? "Signed copy URL is unavailable." : result.error), {
          action: "SignDialog.downloadSignedCopy",
          extra: { signatureId: signedState.signatureId },
        });
        setError("Failed to load signed document");
      }
    } catch (e) {
      logError(e, { action: "SignDialog.downloadSignedCopy", extra: { signatureId: signedState.signatureId } });
      setError("Failed to load signed document");
    }
  }

  const successView = signedState ? (
    <div className="flex flex-col items-center justify-center gap-4 py-12">
      <CheckCircle className="h-16 w-16 text-success" />
      <div className="text-center">
        <h3 className="font-bold text-xl">Document Signed!</h3>
        <p className="mt-1 text-base-content/60 text-sm">Signed on {signedState.signedAt}</p>
      </div>
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {getSignedCopyUrl && (
        <button type="button" className="btn btn-outline btn-sm" onClick={handleDownloadSignedCopy}>
          <Download className="h-4 w-4" />
          Download Signed PDF
        </button>
      )}
      {signedCopyUrl && (
        <a href={signedCopyUrl} target="_blank" rel="noopener noreferrer" className="link">
          Open signed copy
        </a>
      )}
      <button type="button" className="btn btn-primary" onClick={() => handleClose(true)}>
        Done
      </button>
    </div>
  ) : null;

  // --- Shared sub-elements ---

  const errorAlert = error ? (
    <div role="alert" className="alert alert-error mb-4 text-sm">
      <span>{error}</span>
    </div>
  ) : null;

  const closeButton = (
    <button
      type="button"
      className="btn btn-ghost btn-sm btn-square shrink-0"
      onClick={() => handleClose()}
      aria-label="Close"
      disabled={loading}
    >
      ✕
    </button>
  );

  const cancelButton = (
    <button type="button" className="btn btn-outline flex-1" onClick={() => handleClose()} disabled={loading}>
      {readOnly ? "Close" : "Cancel"}
    </button>
  );

  const signButton = !readOnly ? (
    <button type="button" className="btn btn-primary flex-1" onClick={handleSign} disabled={!canSign || loading}>
      {loading ? (
        <>
          <span className="loading loading-spinner loading-sm" />
          Signing...
        </>
      ) : (
        signButtonLabel
      )}
    </button>
  ) : null;

  const signatureSection = !readOnly ? (
    <SignatureFormFields
      idPrefix={content.kind === "none" ? "compact" : "wide"}
      legalName={legalName}
      onLegalNameChange={setLegalName}
      signingDate={signingDate}
      onSignatureChange={setSignatureDataUrl}
      agreed={agreed}
      onAgreedChange={setAgreed}
    />
  ) : null;

  // --- Content rendering by kind ---

  function renderContentBody() {
    switch (content.kind) {
      case "html":
        return (
          <div
            className="prose prose-sm max-w-none"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: Content is sanitized with sanitize-html before rendering
            dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
          />
        );
      case "file":
        return (
          <div className="max-h-[min(50vh,28rem)] min-h-[12rem] overflow-auto rounded-lg border border-base-300 bg-base-200/40">
            {open && (
              <DocumentPreviewBody
                renderFilePreview={renderFilePreview}
                open={open}
                key={previewKey}
                filePath={content.filePath}
                onSignedUrlChange={handlePreviewUrlChange}
                fileName={document.name}
                getDownloadUrl={resolvedGetDownloadUrl}
                className="min-h-[12rem]"
              />
            )}
          </div>
        );
      case "external":
        return (
          <div className="max-h-[min(50vh,28rem)] min-h-[12rem] overflow-auto rounded-lg border border-base-300 bg-base-200/40">
            {open && (
              <DocumentPreviewBody
                renderFilePreview={renderFilePreview}
                open={open}
                fileName={document.name}
                externalUrl={content.externalUrl}
                getDownloadUrl={resolvedGetDownloadUrl}
                className="min-h-[12rem]"
              />
            )}
          </div>
        );
      case "none":
        return null;
    }
  }

  // --- Layout ---

  if (!wide) {
    // Compact layout for "none" content
    return (
      <dialog
        ref={dialogRef}
        className="modal"
        aria-modal="true"
        aria-labelledby={titleId}
        onCancel={(event) => {
          if (loading) {
            event.preventDefault();
          }
        }}
        onClose={() => handleClose()}
      >
        <div className="modal-box w-11/12 max-w-lg">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 id={titleId} className="font-bold text-lg">
                Sign document
              </h3>
              <p className="truncate text-base-content/60 text-sm">You are about to sign: {document.name}</p>
            </div>
            {closeButton}
          </div>

          {signedState ? (
            successView
          ) : (
            <div className="mt-4 space-y-4">
              {document.description && <p className="text-base-content/60 text-sm">{document.description}</p>}

              {errorAlert}

              {signatureSection}

              <div className="flex gap-2">
                {cancelButton}
                {signButton}
              </div>
            </div>
          )}
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit" disabled={loading}>
            close
          </button>
        </form>
      </dialog>
    );
  }

  // Wide layout for html / file / external
  const maxWidthClass = content.kind === "html" ? "max-w-3xl" : "max-w-5xl";

  return (
    <dialog
      ref={dialogRef}
      className="modal modal-bottom sm:modal-middle"
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (loading) {
          event.preventDefault();
        }
      }}
      onClose={() => handleClose()}
    >
      <div className={`modal-box flex max-h-[90svh] w-11/12 ${maxWidthClass} flex-col p-0`}>
        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-base-300 border-b px-6 py-3">
          <div className="min-w-0">
            <h3 id={titleId} className="font-bold text-lg">
              {content.kind === "html" ? `Sign: ${document.name}` : "Sign document"}
            </h3>
            {content.kind !== "html" && (
              <>
                <p className="text-base-content/60 text-sm">Review the document below, then sign.</p>
                <p className="truncate text-base-content/60 text-sm">{document.name}</p>
              </>
            )}
          </div>
          {closeButton}
        </div>

        {signedState ? (
          successView
        ) : (
          <>
            {/* Scrollable content */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {content.kind === "html" ? (
                <div className="flex-1 overflow-y-auto px-6 py-4">
                  {renderContentBody()}

                  {!readOnly && (
                    <div className="mt-6 border-base-300 border-t pt-6">
                      <h4 className="mb-3 font-semibold text-base">Electronic Signature</h4>
                      {errorAlert}
                      {signatureSection}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="border-base-300 border-b px-6 py-3">
                    <h4 className="mb-2 font-semibold text-sm">Document preview</h4>
                    {renderContentBody()}
                  </div>

                  {!readOnly && (
                    <div className="flex-1 overflow-y-auto px-6 py-4">
                      {document.description && (
                        <p className="mb-4 text-base-content/60 text-sm">{document.description}</p>
                      )}
                      {errorAlert}
                      <h4 className="mb-3 font-semibold text-base">Electronic signature</h4>
                      {signatureSection}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="sticky bottom-0 flex gap-2 border-base-300 border-t bg-base-100 px-6 py-3 shadow-[0_-1px_3px_rgba(0,0,0,0.05)]">
              {cancelButton}
              {signButton}
            </div>
          </>
        )}
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit" disabled={loading}>
          close
        </button>
      </form>
    </dialog>
  );
}
