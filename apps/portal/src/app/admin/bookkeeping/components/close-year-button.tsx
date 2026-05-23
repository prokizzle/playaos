"use client";

import { useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { AlertTriangle, Loader2 } from "lucide-react";

import { closeYear } from "../actions";

interface CloseYearButtonProps {
  year: number;
}

export function CloseYearButton({ year }: CloseYearButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  async function handleClose() {
    setIsLoading(true);
    setError(null);
    try {
      const result = await closeYear(year);

      if (!result.success) {
        setError(result.error);
        return;
      }

      dialogRef.current?.close();
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Failed to close the year. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-error btn-sm"
        onClick={() => {
          setError(null);
          dialogRef.current?.showModal();
        }}
      >
        Close Year
      </button>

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
          <h3 className="font-bold text-lg">Close {year}?</h3>
          <div className="space-y-3 py-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
              <div className="text-sm">
                <p className="font-medium">This action cannot be undone.</p>
                <ul className="mt-2 list-disc pl-4 text-base-content/70">
                  <li>The {year} financial data will be locked (read-only)</li>
                  <li>A new {year + 1} year will be created in planning state</li>
                  <li>Fee tiers and pricing windows will be rolled forward</li>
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
              <button type="submit" className="btn btn-ghost" disabled={isLoading}>
                Cancel
              </button>
            </form>
            <button type="button" className="btn btn-error" onClick={handleClose} disabled={isLoading}>
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Close {year}
            </button>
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
