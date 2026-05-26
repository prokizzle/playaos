import Link from "next/link";

import { Button } from "@playaos/ui-kit";
import { AlertTriangle } from "lucide-react";

interface NoActiveYearBannerProps {
  hasPlanningYear: boolean;
}

export function NoActiveYearBanner({ hasPlanningYear }: NoActiveYearBannerProps) {
  return (
    <div className="alert alert-warning">
      <AlertTriangle className="h-5 w-5" />
      <div>
        <h3 className="font-bold">No Active Camp Year</h3>
        <p className="text-sm">
          {hasPlanningYear
            ? "A camp year is being prepared. Activate it from Bookkeeping to start operations."
            : "No camp year is active or in planning. Go to Bookkeeping to review past years."}
        </p>
      </div>
      <Button asChild variant="warning" size="sm">
        <Link href={hasPlanningYear ? "/admin/bookkeeping/setup" : "/admin/bookkeeping/archive"}>
          {hasPlanningYear ? "Go to Year Setup" : "View Archive"}
        </Link>
      </Button>
    </div>
  );
}
