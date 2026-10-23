"use client";

import { useState } from "react";

import { Loader2 } from "lucide-react";

import type { Result } from "@/lib/errors/result";

interface ConfirmButtonsProps {
  token: string;
  actions: {
    confirmShelterRequest: (token: string) => Promise<Result<void>>;
    declineShelterRequest: (token: string) => Promise<Result<void>>;
  };
}

export function ConfirmButtons({ token, actions }: ConfirmButtonsProps) {
  const [status, setStatus] = useState<"idle" | "confirming" | "declining" | "confirmed" | "declined" | "error">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleConfirm() {
    setStatus("confirming");
    setErrorMessage(null);
    const result = await actions.confirmShelterRequest(token);
    if (result.success) {
      setStatus("confirmed");
    } else {
      setErrorMessage(result.error ?? "Something went wrong. Please try again.");
      setStatus("error");
    }
  }

  async function handleDecline() {
    setStatus("declining");
    setErrorMessage(null);
    const result = await actions.declineShelterRequest(token);
    if (result.success) {
      setStatus("declined");
    } else {
      setErrorMessage(result.error ?? "Something went wrong. Please try again.");
      setStatus("error");
    }
  }

  if (status === "confirmed") {
    return (
      <div className="alert alert-success">
        <span>Request confirmed! The member has been added to your shelter.</span>
      </div>
    );
  }

  if (status === "declined") {
    return (
      <div className="alert alert-info">
        <span>Request declined. The member has been removed from your shelter.</span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {errorMessage && (
        <div className="alert alert-error text-sm">
          <span>{errorMessage}</span>
        </div>
      )}

      <button
        type="button"
        onClick={handleConfirm}
        disabled={status === "confirming" || status === "declining"}
        className="btn btn-primary w-full"
      >
        {status === "confirming" ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Confirming…
          </>
        ) : (
          "Confirm"
        )}
      </button>

      <button
        type="button"
        onClick={handleDecline}
        disabled={status === "confirming" || status === "declining"}
        className="btn btn-outline btn-error w-full"
      >
        {status === "declining" ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Declining…
          </>
        ) : (
          "Decline"
        )}
      </button>
    </div>
  );
}
