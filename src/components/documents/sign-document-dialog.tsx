"use client";

import { useEffect, useRef, useState } from "react";

import type { SignatureType, WaiverContent } from "@playa-os/portal-data/waivers/types";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";

import { SignaturePad } from "./signature-pad";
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
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: SignDocumentDialogActions;
}

export function SignDocumentDialog({ document, signerName, open, onOpenChange, actions }: SignDocumentDialogProps) {
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signatureData, setSignatureData] = useState<{ dataUrl: string; type: "drawn" | "typed" } | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function handleClose() {
    onOpenChange(false);
    setAgreed(false);
    setSignatureData(null);
    setError(null);
  }

  async function handleSign() {
    setLoading(true);
    setError(null);

    try {
      if (document.requires_esignature && signatureData) {
        const result = await actions.sign(document.id, {
          dataUrl: signatureData.dataUrl,
          type: signatureData.type,
          signerName,
        });
        if (result.error) {
          setError(result.error);
        } else {
          handleClose();
        }
      } else {
        const result = await actions.sign(document.id);
        if (result.error) {
          setError(result.error);
        } else {
          handleClose();
        }
      }
    } catch (err) {
      logError(err, { action: "SignDocumentDialog.handleSign", extra: { documentId: document.id } });
      setError("Failed to sign document. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const canSign = document.requires_esignature ? !!signatureData?.dataUrl && agreed : agreed;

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
              <WaiverRenderer content={document.content} />
            </section>
          )}

          {error && <div className="rounded bg-error/10 p-3 text-error text-sm">{error}</div>}

          {document.requires_esignature && (
            <SignaturePad
              signerName={signerName}
              onSignatureChange={(dataUrl, type) => {
                setSignatureData(dataUrl ? { dataUrl, type } : null);
              }}
            />
          )}

          <div className="flex items-start gap-3">
            <input
              type="checkbox"
              id="agree"
              className="checkbox mt-1"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            <label htmlFor="agree" className="text-sm">
              I have read and agree to the terms of this document. I understand that my{" "}
              {document.requires_esignature ? "signature" : "acknowledgment"} is legally binding.
            </label>
          </div>

          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={handleClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              className="flex-1"
              onClick={handleSign}
              disabled={!canSign || loading}
              loading={loading}
              loadingLabel="Signing..."
            >
              Sign Document
            </Button>
          </div>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit">close</button>
      </form>
    </dialog>
  );
}
