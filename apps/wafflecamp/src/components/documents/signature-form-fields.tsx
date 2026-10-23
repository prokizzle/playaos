"use client";

import type { ReactElement } from "react";

import { SignaturePad } from "@/components/documents/signature-pad";

export interface SignatureFormFieldsProps {
  readonly idPrefix: string;
  readonly legalName: string;
  readonly onLegalNameChange: (value: string) => void;
  readonly signingDate: string;
  readonly onSignatureChange: (url: string | null) => void;
  readonly agreed: boolean;
  readonly onAgreedChange: (checked: boolean) => void;
}

export function SignatureFormFields({
  idPrefix,
  legalName,
  onLegalNameChange,
  signingDate,
  onSignatureChange,
  agreed,
  onAgreedChange,
}: SignatureFormFieldsProps): ReactElement {
  return (
    <>
      <fieldset className="fieldset">
        <label htmlFor={`legal-name-${idPrefix}`} className="fieldset-legend">
          Legal Name
        </label>
        <input
          id={`legal-name-${idPrefix}`}
          type="text"
          className="input input-bordered w-full"
          placeholder="Your full legal name"
          value={legalName}
          onChange={(e) => onLegalNameChange(e.target.value)}
          autoComplete="name"
        />
      </fieldset>

      <fieldset className="fieldset mt-4">
        <label htmlFor={`signing-date-${idPrefix}`} className="fieldset-legend">
          Date
        </label>
        <input
          id={`signing-date-${idPrefix}`}
          type="date"
          className="input input-bordered w-full"
          value={signingDate}
          readOnly
        />
      </fieldset>

      <fieldset className="fieldset mt-4">
        <span id={`signature-label-${idPrefix}`} className="fieldset-legend">
          Signature
        </span>
        <SignaturePad
          onSignatureChange={onSignatureChange}
          height={150}
          aria-labelledby={`signature-label-${idPrefix}`}
        />
      </fieldset>

      <div className="mt-4 flex items-start gap-3">
        <input
          type="checkbox"
          id={`agree-${idPrefix}`}
          className="checkbox mt-1"
          checked={agreed}
          onChange={(e) => onAgreedChange(e.target.checked)}
        />
        <label htmlFor={`agree-${idPrefix}`} className="text-sm">
          I have read and agree to the terms of this document. I understand that my electronic signature is legally
          binding.
        </label>
      </div>
    </>
  );
}
