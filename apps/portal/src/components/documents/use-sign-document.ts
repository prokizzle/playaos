import { useEffect, useRef, useState } from "react";

import type { SignatureType } from "@playa-os/portal-data/waivers/types";
import { logError } from "@playa-os/portal-infra/errors/logger";

interface SignDocumentTarget {
  id: string;
  requires_esignature?: boolean;
}

interface UseSignDocumentArgs {
  document: SignDocumentTarget;
  signerName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sign: (
    documentId: string,
    signatureData?: { dataUrl: string; type: SignatureType; signerName: string },
  ) => Promise<{ error?: string; success?: boolean }>;
}

export function useSignDocument({ document, signerName, open, onOpenChange, sign }: UseSignDocumentArgs) {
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

  const canSign = document.requires_esignature ? !!signatureData?.dataUrl && agreed : agreed;

  async function handleSign() {
    // Self-contained precondition: never sign without meeting canSign (e.g. an
    // e-signature doc with no signature data), independent of the UI disabled state.
    if (!canSign) return;
    setLoading(true);
    setError(null);

    try {
      const result =
        document.requires_esignature && signatureData
          ? await sign(document.id, { dataUrl: signatureData.dataUrl, type: signatureData.type, signerName })
          : await sign(document.id);
      if (result.error) {
        setError(result.error);
      } else {
        handleClose();
      }
    } catch (err) {
      logError(err, { action: "SignDocumentDialog.handleSign", extra: { documentId: document.id } });
      setError("Failed to sign document. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return {
    agreed,
    setAgreed,
    loading,
    error,
    signatureData,
    setSignatureData,
    dialogRef,
    handleClose,
    handleSign,
    canSign,
  };
}
