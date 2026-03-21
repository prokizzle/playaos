"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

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
    const result = await activateYear(year);
    setIsLoading(false);

    if (!result.success) {
      setError(result.error);
      return;
    }

    router.push("/admin/bookkeeping");
  }

  return (
    <div>
      {error && (
        <div className="alert alert-error mb-2 text-sm">
          <span>{error}</span>
        </div>
      )}
      <button type="button" className="btn btn-primary" onClick={handleActivate} disabled={isLoading}>
        {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
        Activate {year}
      </button>
    </div>
  );
}
