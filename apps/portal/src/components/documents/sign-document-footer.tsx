import { useId } from "react";

import { Button } from "@playaos/ui-kit";

interface SignDocumentFooterProps {
  requiresEsignature?: boolean;
  agreed: boolean;
  onAgreedChange: (agreed: boolean) => void;
  canSign: boolean;
  loading: boolean;
  onCancel: () => void;
  onSign: () => void;
}

export function SignDocumentFooter({
  requiresEsignature,
  agreed,
  onAgreedChange,
  canSign,
  loading,
  onCancel,
  onSign,
}: SignDocumentFooterProps) {
  const agreeId = useId();
  return (
    <>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          id={agreeId}
          className="checkbox mt-1"
          checked={agreed}
          onChange={(e) => onAgreedChange(e.target.checked)}
        />
        <label htmlFor={agreeId} className="text-sm">
          I have read and agree to the terms of this document. I understand that my{" "}
          {requiresEsignature ? "signature" : "acknowledgment"} is legally binding.
        </label>
      </div>

      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="primary"
          className="flex-1"
          onClick={onSign}
          disabled={!canSign}
          loading={loading}
          loadingLabel="Signing..."
        >
          Sign Document
        </Button>
      </div>
    </>
  );
}
