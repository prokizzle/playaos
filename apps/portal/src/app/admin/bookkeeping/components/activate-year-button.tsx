"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { ArrowRight, Loader2 } from "lucide-react";

import { activateYear } from "../actions";

interface ActivateYearButtonProps {
  year: number;
}

export function ActivateYearButton({ year }: ActivateYearButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleActivate() {
    setIsLoading(true);
    setError(null);
    try {
      const result = await activateYear(year);

      if (!result.success) {
        setError(result.error);
        return;
      }

      router.push("/admin/bookkeeping");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Failed to activate year. Please try again.");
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
