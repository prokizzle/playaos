"use client";

import { useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";
import { Check, Copy } from "lucide-react";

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
    <Button variant="ghost" size="sm" onClick={handleCopy} aria-label={copied ? "Copied!" : "Copy promo code"}>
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
    </Button>
  );
}
