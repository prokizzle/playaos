import type { Metadata } from "next";

import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";

import { DeleteAccountForm } from "./form";

export const metadata: Metadata = {
  title: "Request Data Deletion | Waffles & House",
  description: "Request deletion of your personal data from Waffles & House.",
};

export default function DeleteAccountPage() {
  redirectToPlayaosPortal("/member/settings/account");
  return (
    <div className="w-full max-w-lg">
      <div className="prose prose-sm mb-6">
        <h1>Request Data Deletion</h1>
        <p>
          Under GDPR and CCPA, you have the right to request deletion of your personal data. Submit this form and
          we&apos;ll process your request within 30 days.
        </p>
      </div>

      <DeleteAccountForm />

      <div className="prose prose-sm mt-8">
        <p className="text-base-content/60 text-xs">
          You can also email us directly at <a href="mailto:info@wafflecamp.com">info@wafflecamp.com</a> with the
          subject line &quot;Data Deletion Request&quot;.
        </p>
      </div>
    </div>
  );
}
