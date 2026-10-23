"use client";

import type { JSX } from "react";
import { useState } from "react";

interface ShareListingScreenProps {
  shareUrl: string;
  onContinue: () => void;
}

export function ShareListingScreen({ shareUrl, onContinue }: ShareListingScreenProps): JSX.Element {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-md space-y-6 text-center">
        <div>
          <h1 className="font-bold text-2xl">Your listing is live!</h1>
          <p className="mt-2 text-base-content/60">Share this link so others can find your shelter.</p>
        </div>

        <div className="flex items-center gap-2 rounded-box bg-base-200 p-3">
          <a
            href={shareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="link link-primary min-w-0 flex-1 truncate text-left text-sm"
          >
            {shareUrl}
          </a>
          <button type="button" onClick={handleCopy} className="btn btn-ghost btn-sm shrink-0">
            {copied ? "Copied!" : "Copy"}
          </button>
        </div>

        <button type="button" onClick={onContinue} className="btn btn-primary w-full">
          Continue to Dashboard
        </button>
      </div>
    </div>
  );
}
