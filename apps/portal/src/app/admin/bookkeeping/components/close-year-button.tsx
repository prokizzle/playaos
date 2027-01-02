"use client";

import { useRef, useState } from "react";

import { usePathname, useRouter } from "next/navigation";

import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { AlertTriangle, Loader2 } from "lucide-react";

import type { CampYearEventOutcome } from "@/lib/camp-year-event-notice";
import { withCampYearEventParam } from "@/lib/camp-year-event-param";

interface CloseYearButtonActions {
  closeYear: (year: number) => Promise<Result<CampYearEventOutcome[]>>;
}

interface CloseYearButtonProps {
  year: number;
  actions: CloseYearButtonActions;
}

export function CloseYearButton({ year, actions }: CloseYearButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const pathname = usePathname();

  async function handleClose() {
    setIsLoading(true);
    setError(null);
    try {
      const result = await actions.closeYear(year);

      if (!result.success) {
        setError(result.error);
        return;
      }

      dialogRef.current?.close();
      // The notice rides in the URL: once the year closes, the page no longer renders this button.
      const next = withCampYearEventParam(pathname, result.data);
      if (next === pathname) router.refresh();
      else router.replace(next);
    } catch (error) {
      logError(error, { action: "bookkeeping.closeYear" });
      setError("Failed to close the year. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <>
      <Button
        variant="error"
        size="sm"
        onClick={() => {
          setError(null);
          dialogRef.current?.showModal();
        }}
      >
        Close {year}
      </Button>

      <dialog
        ref={dialogRef}
        className="modal"
        onCancel={(event) => {
          if (isLoading) {
            event.preventDefault();
          }
        }}
      >
        <div className="modal-box">
          <h3 className="font-bold text-lg">
            Close {year} and start {year + 1}?
          </h3>
          <div className="space-y-3 py-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
              <div className="text-sm">
                <p className="font-medium">This action cannot be undone.</p>
                <ul className="mt-2 list-disc pl-4 text-base-content/70">
                  <li>{year} closes. Its event is archived and becomes read-only.</li>
                  <li>{year + 1} starts and becomes the active year right away.</li>
                  <li>
                    Vendors, inventory and important dates are copied to {year + 1}, unless {year + 1} is already set
                    up.
                  </li>
                  <li>Fee tiers and pricing windows are not copied. Add them for {year + 1} afterwards.</li>
                  <li>If {year + 1} already has an event with dates and a timezone, that event is published.</li>
                </ul>
              </div>
            </div>
            {error && (
              <div className="alert alert-error text-sm">
                <span>{error}</span>
              </div>
            )}
          </div>
          <div className="modal-action">
            <form method="dialog">
              <Button variant="ghost" type="submit" disabled={isLoading}>
                Cancel
              </Button>
            </form>
            <Button variant="error" loading={isLoading} onClick={handleClose}>
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Close {year} and start {year + 1}
            </Button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit" disabled={isLoading}>
            close
          </button>
        </form>
      </dialog>
    </>
  );
}
