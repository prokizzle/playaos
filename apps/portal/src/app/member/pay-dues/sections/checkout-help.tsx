import { Info } from "lucide-react";

import { RichText } from "@/components/richtext-html";
import { formatCurrency } from "@/lib/content";

import { checkoutHelpScholarshipReminderHtml, checkoutHelpStepsHtml, checkoutHelpTitle } from "../copy";

export function CheckoutHelp({
  selectedTier,
  hasScholarship,
}: {
  selectedTier: { name: string; amount: number } | null;
  hasScholarship: boolean;
}) {
  return (
    <div className="collapse-arrow collapse border border-info/30 bg-info/5">
      <input type="checkbox" />
      <div className="collapse-title flex items-center gap-2 font-medium">
        <Info className="h-4 w-4 text-info" />
        {checkoutHelpTitle}
      </div>
      <div className="collapse-content space-y-3 text-sm">
        {selectedTier && (
          <p>
            Your <span className="font-semibold">{selectedTier.name}</span> tier dues are{" "}
            <span className="font-semibold">{formatCurrency(selectedTier.amount)}</span> — that's all you need to pay.
          </p>
        )}
        <RichText html={checkoutHelpStepsHtml} className="[&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5" />
        {hasScholarship && <RichText html={checkoutHelpScholarshipReminderHtml} className="font-medium text-success" />}
      </div>
    </div>
  );
}
