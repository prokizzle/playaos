"use client";

import type { WaiverVars } from "@playa-os/portal-data/waivers/interpolate";
import type { SignatureType, WaiverContent } from "@playa-os/portal-data/waivers/types";

import { SignDocumentFooter } from "./sign-document-footer";
import { SignaturePad } from "./signature-pad";
import { useSignDocument } from "./use-sign-document";
import { WaiverRenderer } from "./waiver-renderer";

export interface SignDocumentDialogActions {
  sign: (
    documentId: string,
    signatureData?: { dataUrl: string; type: SignatureType; signerName: string },
  ) => Promise<{ error?: string; success?: boolean }>;
}

interface SignDocumentDialogProps {
  document: {
    id: string;
    name: string;
    description: string | null;
    content?: WaiverContent | null;
    requires_esignature?: boolean;
  };
  signerName: string;
  vars?: WaiverVars;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: SignDocumentDialogActions;
}

export function SignDocumentDialog({
  document,
  signerName,
  vars,
  open,
  onOpenChange,
  actions,
}: SignDocumentDialogProps) {
  const { agreed, setAgreed, loading, error, setSignatureData, dialogRef, handleClose, handleSign, canSign } =
    useSignDocument({ document, signerName, open, onOpenChange, sign: actions.sign });

  return (
    <dialog ref={dialogRef} className="modal" onClose={handleClose}>
      <div className="modal-box max-w-lg">
        <h3 className="font-bold text-lg">Sign Document</h3>
        <p className="text-base-content/60 text-sm">{document.name}</p>

        <div className="mt-4 space-y-4">
          {document.description && <p className="text-base-content/60 text-sm">{document.description}</p>}
          {document.content && (
            <section
              className="max-h-80 overflow-y-auto rounded-lg border border-base-300 bg-base-100 p-4"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need focus to scroll the trapped modal content.
              tabIndex={0}
              aria-label="Waiver content"
            >
              <WaiverRenderer content={document.content} vars={vars} />
            </section>
          )}

          {error && (
            <div role="alert" className="rounded bg-error/10 p-3 text-error text-sm">
              {error}
            </div>
          )}

          {document.requires_esignature && (
            <SignaturePad
              signerName={signerName}
              onSignatureChange={(dataUrl, type) => {
                setSignatureData(dataUrl ? { dataUrl, type } : null);
              }}
            />
          )}

          <SignDocumentFooter
            requiresEsignature={document.requires_esignature}
            agreed={agreed}
            onAgreedChange={setAgreed}
            canSign={canSign}
            loading={loading}
            onCancel={handleClose}
            onSign={handleSign}
          />
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit">close</button>
      </form>
    </dialog>
  );
}
