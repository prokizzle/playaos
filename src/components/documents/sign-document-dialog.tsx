"use client";

import { useEffect, useRef, useState } from "react";

import { EmbedSignDocument } from "@documenso/embed-react";

import { logError } from "@/lib/errors/logger";

export interface SignDocumentDialogActions {
  sign: (documentId: string) => Promise<{ error?: string; success?: boolean }>;
  createSigningRequest?: (documentId: string) => Promise<{ token: string; documensoDocumentId: number; host: string }>;
}

interface SignDocumentDialogProps {
  document: {
    id: string;
    name: string;
    description: string | null;
    requires_esignature?: boolean;
  };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: SignDocumentDialogActions;
}

export function SignDocumentDialog({ document, open, onOpenChange, actions }: SignDocumentDialogProps) {
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingToken, setSigningToken] = useState<string | null>(null);
  const [signingHost, setSigningHost] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (open) {
      dialogRef.current?.showModal();

      // If e-signature required, fetch signing token
      if (document.requires_esignature && actions.createSigningRequest) {
        setLoading(true);
        setError(null);
        actions
          .createSigningRequest(document.id)
          .then((result) => {
            setSigningToken(result.token);
            setSigningHost(result.host);
          })
          .catch((e) => {
            const errorMessage = e instanceof Error ? e.message : "Failed to prepare signing";
            setError(errorMessage);
            logError(e, {
              action: "SignDocumentDialog.createSigningRequest",
              extra: { documentId: document.id },
            });
          })
          .finally(() => setLoading(false));
      }
    } else {
      dialogRef.current?.close();
      setSigningToken(null);
      setSigningHost(null);
    }
  }, [open, document.requires_esignature, document.id, actions]);

  async function handleSign() {
    setLoading(true);
    setError(null);
    const result = await actions.sign(document.id);
    setLoading(false);

    if (result.error) {
      setError(result.error);
    } else {
      onOpenChange(false);
      setAgreed(false);
    }
  }

  async function handleDocumensoComplete() {
    // Record the signature in our database
    const result = await actions.sign(document.id);
    if (result.error) {
      setError(result.error);
    } else {
      onOpenChange(false);
    }
  }

  const isEsignature = document.requires_esignature && actions.createSigningRequest;

  return (
    <dialog
      ref={dialogRef}
      className={`modal ${isEsignature ? "modal-bottom sm:modal-middle" : ""}`}
      onClose={() => onOpenChange(false)}
    >
      <div className={`modal-box ${isEsignature ? "h-[80vh] max-w-4xl" : ""}`}>
        <h3 className="font-bold text-lg">Sign Document</h3>
        <p className="text-base-content/60 text-sm">You are about to sign: {document.name}</p>

        <div className="mt-4 space-y-4">
          {document.description && !isEsignature && (
            <p className="text-base-content/60 text-sm">{document.description}</p>
          )}

          {error && <div className="rounded bg-error/10 p-3 text-error text-sm">{error}</div>}

          {isEsignature ? (
            // Embedded Documenso signing UI
            loading ? (
              <div className="flex h-96 items-center justify-center">
                <span className="loading loading-spinner loading-lg" />
                <span className="ml-3">Preparing document for signing...</span>
              </div>
            ) : signingToken && signingHost ? (
              <div className="h-[calc(80vh-10rem)]">
                <EmbedSignDocument
                  className="h-full w-full"
                  host={signingHost}
                  token={signingToken}
                  onDocumentCompleted={handleDocumensoComplete}
                  onDocumentError={(err: string) => setError(err)}
                />
              </div>
            ) : null
          ) : (
            // Existing checkbox signing UI
            <>
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  id="agree"
                  className="checkbox mt-1"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                />
                <label htmlFor="agree" className="text-sm">
                  I have read and agree to the terms of this document. I understand that my electronic signature is
                  legally binding.
                </label>
              </div>

              <div className="flex gap-2">
                <button type="button" className="btn btn-outline flex-1" onClick={() => onOpenChange(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary flex-1"
                  onClick={handleSign}
                  disabled={!agreed || loading}
                >
                  {loading ? "Signing..." : "Sign Document"}
                </button>
              </div>
            </>
          )}

          {isEsignature && !loading && (
            <div className="flex justify-end">
              <button type="button" className="btn btn-outline" onClick={() => onOpenChange(false)}>
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit">close</button>
      </form>
    </dialog>
  );
}
