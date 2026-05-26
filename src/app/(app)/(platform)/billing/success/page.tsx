import Link from "next/link";

import { Button } from "@playaos/ui-kit";
import { CheckCircle } from "lucide-react";

export default function BillingSuccessPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <CheckCircle className="h-16 w-16 text-success" />
      <h1 className="font-bold text-2xl">You're all set!</h1>
      <p className="max-w-sm text-base-content/60">
        Your subscription is active. Your plan will be reflected momentarily.
      </p>
      <Button asChild variant="primary" className="mt-2">
        <Link href="/billing">Back to Billing</Link>
      </Button>
    </div>
  );
}
