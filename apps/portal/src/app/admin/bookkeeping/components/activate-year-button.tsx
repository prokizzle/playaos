"use client";

import { useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { ArrowRight, Loader2 } from "lucide-react";

import type { CampYearEventOutcome } from "@/lib/camp-year-event-notice";
import { withCampYearEventParam } from "@/lib/camp-year-event-param";

import { ActivateYearWarning } from "./activate-year-warning";

interface ActivateYearButtonActions {
  activateYear: (year: number) => Promise<Result<CampYearEventOutcome[]>>;
}

interface ActivateYearButtonProps {
  year: number;
  /** The year was imported and nobody verified it yet; the dialog says so. */
  importUnverified: boolean;
  actions: ActivateYearButtonActions;
}

export function ActivateYearButton({ year, importUnverified, actions }: ActivateYearButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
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

      dialogRef.current?.close();
      // The notice rides in the URL, so it survives the navigation to bookkeeping.
      router.push(withCampYearEventParam("/admin/bookkeeping", result.data));
    } catch (error) {
      logError(error, { action: "bookkeeping.activateYear" });
      setError("Could not make the year active. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <>
      <Button
        variant="primary"
        onClick={() => {
          setError(null);
          dialogRef.current?.showModal();
        }}
      >
        <ArrowRight className="h-4 w-4" />
        Make {year} active
      </Button>

      <dialog
        ref={dialogRef}
        className="modal"
        aria-labelledby={`activate-${year}-title`}
        onCancel={(event) => {
          if (isLoading) event.preventDefault();
        }}
      >
        <div className="modal-box text-base-content">
          <h3 id={`activate-${year}-title`} className="font-bold text-lg">
            Make {year} active?
          </h3>
          <ActivateYearWarning year={year} importUnverified={importUnverified} />
          {error && (
            <div className="alert alert-error text-sm">
              <span>{error}</span>
            </div>
          )}
          <div className="modal-action">
            <form method="dialog">
              <Button variant="ghost" type="submit" disabled={isLoading}>
                Cancel
              </Button>
            </form>
            <Button variant="primary" loading={isLoading} onClick={handleActivate}>
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Make {year} active
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
