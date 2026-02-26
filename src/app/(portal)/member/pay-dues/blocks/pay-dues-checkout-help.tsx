"use client";

import { useCallback, useState } from "react";

import { type SbBlokData, storyblokEditable } from "@storyblok/react";
import { Check, Copy, Info } from "lucide-react";

import { RichText } from "@/components/storyblok-richtext";
import { type DuesTierInfo, formatCurrency, GIVEBUTTER_CHECKOUT_HELP } from "@/lib/content";
import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

const DEFAULT_TITLE = "Before You Pay: Understanding Your Checkout";
const DEFAULT_STEPS = GIVEBUTTER_CHECKOUT_HELP.steps.map((s) => `<li>${s}</li>`).join("");
const DEFAULT_STEPS_HTML = `<ol>${DEFAULT_STEPS}</ol>`;
const DEFAULT_SCHOLARSHIP_REMINDER = "Don't forget to enter your promo code at checkout.";

interface PayDuesCheckoutHelpProps {
  blok: PayDuesBlok;
  selectedTier: DuesTierInfo | null;
  scholarship: { discount_amount: number; promo_code: string } | null;
}

export function PayDuesCheckoutHelp({ blok, selectedTier, scholarship }: PayDuesCheckoutHelpProps) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(scholarship?.promo_code ?? "");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for insecure contexts / older browsers
      const textarea = document.createElement("textarea");
      textarea.value = scholarship?.promo_code ?? "";
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [scholarship?.promo_code]);

  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const stepsHtml = blokRichText(blok, "steps", DEFAULT_STEPS_HTML);
  const scholarshipReminderHtml = blokRichText(blok, "scholarship_reminder", DEFAULT_SCHOLARSHIP_REMINDER);

  return (
    <div {...storyblokEditable(blok as SbBlokData)} className="collapse-arrow collapse border border-info/30 bg-info/5">
      <input type="checkbox" defaultChecked />
      <div className="collapse-title flex items-center gap-2 font-medium">
        <Info className="h-4 w-4 text-info" />
        {title}
      </div>
      <div className="collapse-content space-y-3 text-sm">
        {selectedTier && (
          <p>
            Your dues for <span className="font-semibold">{selectedTier.name}</span> are{" "}
            <span className="font-semibold">{formatCurrency(selectedTier.amount)}</span> — that's all you need to pay.
          </p>
        )}
        <RichText html={stepsHtml} className="[&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5" />
        {scholarship && (
          <div className="space-y-1">
            <RichText html={scholarshipReminderHtml} className="font-medium text-success" />
            <p className="flex items-center gap-2">
              Your promo code:{" "}
              <code className="rounded bg-base-200 px-2 py-0.5 font-bold">{scholarship.promo_code}</code>
              <button type="button" className="btn btn-ghost btn-xs" onClick={handleCopy} aria-label="Copy promo code">
                {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
              </button>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
