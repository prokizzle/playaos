"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { ArrowRight, Loader2 } from "lucide-react";

import type { CampYearEventOutcome } from "@/lib/camp-year-event-notice";
import { withCampYearEventParam } from "@/lib/camp-year-event-param";

interface ActivateYearButtonActions {
  activateYear: (year: number) => Promise<Result<CampYearEventOutcome[]>>;
}

interface ActivateYearButtonProps {
  year: number;
  actions: ActivateYearButtonActions;
}

export function ActivateYearButton({ year, actions }: ActivateYearButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleActivate() {
    setIsLoading(true);
    setError(null);
    try {
      const result = await actions.activateYear(year);

      if (!result.success) {
        setError(result.error);
        return;
      }

      // The notice rides in the URL, so it survives the navigation to bookkeeping.
      router.push(withCampYearEventParam("/admin/bookkeeping", result.data));
    } catch (error) {
      logError(error, { action: "bookkeeping.activateYear" });
      setError("Failed to activate year. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div>
      {error && (
        <div className="alert alert-error mb-2 text-sm">
          <span>{error}</span>
        </div>
      )}
      <Button variant="primary" loading={isLoading} onClick={handleActivate}>
        {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
        Activate {year}
      </Button>
    </div>
  );
}
