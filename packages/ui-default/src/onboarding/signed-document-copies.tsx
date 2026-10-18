"use client";

import { useState } from "react";

import type { Result } from "./contracts";
import { isExternalUrl } from "./documents/external-url";

export interface SignedDocumentCopy {
  signatureId: string;
  name: string;
}
export interface SignedDocumentCopiesProps {
  copies: SignedDocumentCopy[];
  getSignedCopyUrl: (signatureId: string) => Promise<Result<{ url: string }>>;
}
function CopyLink({
  copy,
  getSignedCopyUrl,
}: { copy: SignedDocumentCopy } & Pick<SignedDocumentCopiesProps, "getSignedCopyUrl">) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function prepare() {
    setBusy(true);
    setError(null);
    setUrl(null);
    try {
      const result = await getSignedCopyUrl(copy.signatureId);
      if (result.success && isExternalUrl(result.data.url)) setUrl(result.data.url);
      else setError(result.success ? "Signed copy URL is unavailable." : result.error);
    } catch {
      setError("Signed copy could not be loaded. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="space-y-2">
      <p>{copy.name} signed</p>
      <button
        type="button"
        className="btn btn-outline btn-sm"
        disabled={busy}
        onClick={() => void prepare()}
        aria-label={`Download signed copy of ${copy.name}`}
      >
        Download signed copy
      </button>
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="link ml-2"
          aria-label={`Open signed copy of ${copy.name}`}
        >
          Open signed copy
        </a>
      )}
      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}
    </li>
  );
}
/** Keep downloads outside the selected gate so advancing does not discard them. */
export function SignedDocumentCopies({ copies, getSignedCopyUrl }: SignedDocumentCopiesProps) {
  if (copies.length === 0) return null;
  return (
    <section aria-label="Signed document copies" className="rounded-lg border border-success/30 bg-success/5 p-4">
      <h2 className="font-semibold">Signed documents</h2>
      <ul className="space-y-3">
        {copies.map((copy) => (
          <CopyLink key={copy.signatureId} copy={copy} getSignedCopyUrl={getSignedCopyUrl} />
        ))}
      </ul>
    </section>
  );
}
