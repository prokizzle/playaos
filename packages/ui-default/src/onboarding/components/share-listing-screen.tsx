"use client";

import { useEffect, useRef, useState } from "react";

interface ShareListingScreenProps {
  shareUrl: string | null;
  onContinue: () => Promise<boolean>;
  error?: string | null;
}

export function ShareListingScreen({ shareUrl, onContinue, error }: ShareListingScreenProps) {
  const [copied, setCopied] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  async function handleCopy() {
    if (!shareUrl) return;
    setActionError(null);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setActionError("Link could not be copied. You can open it directly.");
    }
  }
  async function handleContinue() {
    setContinuing(true);
    setActionError(null);
    try {
      if ((await onContinue()) === false) setActionError("Progress could not be refreshed. Please try again.");
    } catch {
      setActionError("Progress could not be refreshed. Please try again.");
    } finally {
      setContinuing(false);
    }
  }
  return (
    <div className="flex items-center justify-center">
      <div className="w-full max-w-md space-y-6 text-center">
        <div>
          <h1 className="font-bold text-2xl">{shareUrl ? "Your listing is live!" : "Your shelter is saved"}</h1>
          <p className="mt-2 text-base-content/60">
            {shareUrl
              ? "Share this link so others can find your shelter."
              : "Continue to refresh your preparation progress."}
          </p>
        </div>
        {shareUrl && (
          <div className="flex items-center gap-2 rounded-box bg-base-200 p-3">
            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="link link-primary min-w-0 flex-1 truncate text-left text-sm"
            >
              {shareUrl}
            </a>
            <button type="button" onClick={() => void handleCopy()} className="btn btn-ghost btn-sm shrink-0">
              {copied ? "Copied!" : "Copy"}
            </button>
          </div>
        )}
        {(error || actionError) && (
          <p role="alert" className="text-error text-sm">
            {actionError || error}
          </p>
        )}
        <button
          type="button"
          onClick={() => void handleContinue()}
          disabled={continuing}
          className="btn btn-primary w-full"
        >
          Continue to Dashboard
        </button>
      </div>
    </div>
  );
}
