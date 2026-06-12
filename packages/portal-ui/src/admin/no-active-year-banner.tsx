import type { ReactNode } from "react";

import Link from "next/link";

import { Button } from "@playaos/ui-kit";
import { AlertTriangle } from "lucide-react";

interface NoActiveYearBannerProps {
  hasPlanningYear: boolean;
  /** When the org has no camp years at all, the caller passes a bootstrap CTA (Start Camp Year) to render instead of the archive link. */
  action?: ReactNode;
}

export function NoActiveYearBanner({ hasPlanningYear, action }: NoActiveYearBannerProps) {
  return (
    <div className="alert alert-warning">
      <AlertTriangle className="h-5 w-5" />
      <div>
        <h3 className="font-bold">No Active Camp Year</h3>
        <p className="text-sm">
          {hasPlanningYear
            ? "A camp year is being prepared. Activate it from Bookkeeping to start operations."
            : action
              ? "No camp year exists yet. Start one to begin operations."
              : "No camp year is active or in planning. Go to Bookkeeping to review past years."}
        </p>
      </div>
      {action ?? (
        <Button asChild variant="warning" size="sm">
          <Link href={hasPlanningYear ? "/admin/bookkeeping/setup" : "/admin/bookkeeping/archive"}>
            {hasPlanningYear ? "Go to Year Setup" : "View Archive"}
          </Link>
        </Button>
      )}
    </div>
  );
}
