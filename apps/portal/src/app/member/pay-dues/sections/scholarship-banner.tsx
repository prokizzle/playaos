import { CopyPromoCodeButton } from "@/components/payments/copy-promo-code-button";
import { RichText } from "@/components/richtext-html";

import { scholarshipBannerBodyHtml, scholarshipBannerTitle } from "../copy";

export function ScholarshipBanner({ promoCode, discountAmount }: { promoCode: string; discountAmount: string }) {
  return (
    <div role="status" className="alert alert-success">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        className="h-6 w-6 shrink-0 stroke-current"
        fill="none"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
        />
      </svg>
      <div className="flex-1">
        <h3 className="font-bold">{scholarshipBannerTitle}</h3>
        <RichText
          html={scholarshipBannerBodyHtml.replace(/\{\{amount\}\}/g, Number(discountAmount).toFixed(0))}
          className="text-sm"
        />
        <div className="mt-2 flex items-center gap-2">
          <code className="rounded bg-success-content/10 px-3 py-1 font-bold font-mono text-success-content">
            {promoCode}
          </code>
          <CopyPromoCodeButton code={promoCode} />
        </div>
      </div>
    </div>
  );
}
