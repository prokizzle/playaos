import type { ReactNode } from "react";

import Link from "next/link";

import { Button } from "@playaos/ui-kit";
import { AlertTriangle } from "lucide-react";

interface NoActiveYearBannerProps {
  hasPlanningYear: boolean;
  /**
   * The step that gives the org an active year, rendered instead of the link: "Make active" for a
   * planning year, or the bootstrap CTA (Start Camp Year) when the org has no camp years at all.
   */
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
            ? `A camp year is still in planning. Make it active${action ? "" : " in Bookkeeping"} to use the finance pages. Its event is published only if it already has dates and a timezone.`
            : action
              ? "No camp year exists yet. Start one to begin operations."
              : "No camp year is active or in planning. Start the next one in Camp Years."}
        </p>
      </div>
      {action ?? (
        <Button asChild variant="warning" size="sm">
          <Link href={hasPlanningYear ? "/admin/bookkeeping" : "/admin/settings/years"}>
            {hasPlanningYear ? "Go to Bookkeeping" : "Open Camp Years"}
          </Link>
        </Button>
      )}
    </div>
  );
}
