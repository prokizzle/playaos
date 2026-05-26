import Link from "next/link";

import { Button } from "@playaos/ui-kit";
import { XCircle } from "lucide-react";

export default function BillingCancelPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <XCircle className="h-16 w-16 text-base-content/30" />
      <h1 className="font-bold text-2xl">Checkout cancelled</h1>
      <p className="max-w-sm text-base-content/60">No changes were made to your plan. You can upgrade any time.</p>
      <Button asChild variant="outline" className="mt-2">
        <Link href="/billing">Back to Billing</Link>
      </Button>
    </div>
  );
}
