import { formatCurrency } from "@/lib/content";

import { financialAssistanceTitle } from "../copy";

export function FinancialAssistanceCard({
  minAmount,
  assistanceEmail,
}: {
  minAmount: number | null;
  assistanceEmail: string | null;
}) {
  return (
    <div className="rounded-lg border border-info/30 bg-info/10 p-4">
      <h3 className="font-semibold text-base-content">{financialAssistanceTitle}</h3>
      <p className="mt-1 text-base-content/80 text-sm">
        {minAmount != null
          ? `If ${formatCurrency(minAmount)} is out of reach for you this year, we have a limited number of scholarships available. `
          : "If camp dues are out of reach for you this year, we have a limited number of scholarships available. "}
        {assistanceEmail ? (
          <>
            Please don&apos;t hesitate to reach out to{" "}
            <a href={`mailto:${assistanceEmail}`} className="text-info underline">
              {assistanceEmail}
            </a>
            .
          </>
        ) : (
          "Please don't hesitate to reach out to your camp leadership."
        )}
      </p>
    </div>
  );
}
