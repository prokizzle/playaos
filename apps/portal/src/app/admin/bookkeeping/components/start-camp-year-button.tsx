"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { CalendarPlus, Loader2 } from "lucide-react";

interface StartCampYearButtonActions {
  startCampYear: (year: number) => Promise<Result<void>>;
}

interface StartCampYearButtonProps {
  actions: StartCampYearButtonActions;
}

export function StartCampYearButton({ actions }: StartCampYearButtonProps) {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleStart() {
    setIsLoading(true);
    setError(null);
    try {
      const result = await actions.startCampYear(year);

      if (!result.success) {
        setError(result.error);
        return;
      }

      router.refresh();
    } catch (error) {
      logError(error, { action: "bookkeeping.startCampYear" });
      setError("Failed to start camp year. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <div className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      <div className="flex items-center gap-2">
        <input
          type="number"
          className="input input-bordered input-sm w-24"
          value={year}
          min={2000}
          max={2100}
          onChange={(e) => setYear(Number(e.target.value))}
          aria-label="Camp year"
          disabled={isLoading}
        />
        <Button variant="primary" loading={isLoading} onClick={handleStart}>
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarPlus className="h-4 w-4" />}
          Start Camp Year
        </Button>
      </div>
    </div>
  );
}
