"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";
import { Check, Copy } from "lucide-react";

export function CopyLinkButton({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for older browsers / insecure contexts
      const textarea = document.createElement("textarea");
      textarea.value = link;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <div className="flex gap-2">
      <code className="flex-1 overflow-hidden text-ellipsis rounded bg-base-200 px-3 py-2 text-sm">{link}</code>
      <Button
        type="button"
        variant={copied ? "success" : "outline"}
        className="btn-square"
        onClick={handleCopy}
        aria-label={copied ? "Copied!" : "Copy referral link"}
      >
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      </Button>
    </div>
  );
}
