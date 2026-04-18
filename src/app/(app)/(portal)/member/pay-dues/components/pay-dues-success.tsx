"use client";

import Link from "next/link";

import { CheckCircle, PartyPopper } from "lucide-react";

interface PayDuesSuccessProps {
  tierName?: string | null;
}

export function PayDuesSuccess({ tierName }: PayDuesSuccessProps) {
  return (
    <div className="mx-auto max-w-3xl space-y-6 py-8 text-center">
      <div className="flex justify-center">
        <div className="relative">
          <CheckCircle className="h-16 w-16 text-success" />
          <PartyPopper className="absolute -top-2 -right-3 h-6 w-6 text-warning" />
        </div>
      </div>

      <div className="space-y-2">
        <h1 className="font-bold text-3xl">Payment Received!</h1>
        <p className="text-base-content/70 text-lg">
          Your camp dues{tierName ? ` (${tierName} tier)` : ""} have been paid. Thank you!
        </p>
      </div>

      <div className="alert alert-success mx-auto max-w-md">
        <CheckCircle className="h-5 w-5" />
        <span>You're all set for camp. See you on the playa!</span>
      </div>

      <div className="flex justify-center gap-3 pt-2">
        <Link href="/member" className="btn btn-primary">
          Back to Dashboard
        </Link>
      </div>
    </div>
  );
}
