"use client";

import { useState } from "react";

import { Check, Copy } from "lucide-react";

import { logError } from "@/lib/errors/logger";

interface CopyPromoCodeButtonProps {
  code: string;
}

export function CopyPromoCodeButton({ code }: CopyPromoCodeButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      logError(err, { action: "copyPromoCode" });
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="btn btn-ghost btn-sm"
      aria-label={copied ? "Copied!" : "Copy promo code"}
    >
      {copied ? (
        <>
          <Check className="h-4 w-4" />
          Copied!
        </>
      ) : (
        <>
          <Copy className="h-4 w-4" />
          Copy
        </>
      )}
    </button>
  );
}
