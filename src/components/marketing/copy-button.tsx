"use client";

import { useEffect, useRef, useState } from "react";

export function CopyButton({ text, label = "Copy prompt" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  return (
    <button
      type="button"
      onClick={() => {
        // navigator.clipboard is undefined in insecure contexts — the prompt is
        // still selectable text, so do nothing rather than crash.
        if (!navigator.clipboard) return;
        navigator.clipboard
          .writeText(text)
          .then(() => {
            setCopied(true);
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(() => setCopied(false), 2000);
          })
          .catch(() => {
            // Permission denied at write time — same story as above.
          });
      }}
      className="inline-flex items-center justify-center rounded-full bg-[var(--playa-ember)] px-6 py-2.5 font-semibold text-[var(--playa-night)] text-sm transition hover:bg-[var(--playa-glow)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)] focus-visible:outline-offset-2"
    >
      {copied ? "Copied!" : label}
    </button>
  );
}
