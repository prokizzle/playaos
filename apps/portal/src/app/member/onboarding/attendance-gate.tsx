"use client";

import { useState } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import type { AttendanceResponse } from "@playa-os/portal-data/queries/camp-years";
import { logError } from "@playa-os/portal-infra/errors/logger";
import type { ErrorCode, Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { PartyPopper } from "lucide-react";

const ATTENDANCE_SAVE_ERROR = "We couldn't save your attendance response. Please try again in a moment.";

export interface AttendanceGateActions {
  setAttendanceResponse: (response: AttendanceResponse) => Promise<Result<void>>;
}

/** Codes whose server message is safe and useful to show; anything else gets the generic copy. */
const USER_FACING_CODES: ReadonlySet<ErrorCode> = new Set([
  "VALIDATION",
  "AUTH_REQUIRED",
  "FORBIDDEN",
  "EVENT_READ_ONLY",
]);

function getAttendanceErrorMessage(result: Result<void>) {
  if (result.success) return null;
  return USER_FACING_CODES.has(result.code) ? result.error : ATTENDANCE_SAVE_ERROR;
}

export function AttendanceGate({
  memberName,
  eventName,
  actions,
  logoSrc,
}: {
  memberName: string;
  eventName: string;
  actions: AttendanceGateActions;
  logoSrc?: string;
}) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleResponse(response: AttendanceResponse) {
    setIsSubmitting(true);
    setError(null);
    let shouldResetSubmitting = true;

    try {
      const result = await actions.setAttendanceResponse(response);
      if (result.success) {
        shouldResetSubmitting = false;
        router.refresh();
        return;
      }

      setError(getAttendanceErrorMessage(result));
    } catch (error) {
      logError(error, { action: "attendanceGate.setAttendanceResponse" });
      setError(ATTENDANCE_SAVE_ERROR);
    } finally {
      if (shouldResetSubmitting) {
        setIsSubmitting(false);
      }
    }
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="max-w-md space-y-6 text-center">
        <div className="flex justify-center">
          <Image
            src={logoSrc ?? "/logo-nav.png"}
            alt=""
            width={1024}
            height={1024}
            className="fade-in h-48 w-48 animate-in object-contain drop-shadow-xl duration-700 sm:h-64 sm:w-64"
            priority
          />
        </div>

        <div>
          <h1 className="font-bold text-2xl">Welcome back{memberName ? `, ${memberName}` : ""}!</h1>
          <p className="mt-2 text-base-content/60">
            Before we get started, we need to know — are you joining us for {eventName}?
          </p>
        </div>

        {error && (
          <div role="alert" className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-3">
          <Button
            type="button"
            variant="primary"
            size="lg"
            className="w-full"
            onClick={() => handleResponse("attending")}
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <span className="loading loading-spinner" />
            ) : (
              <>
                <PartyPopper className="h-5 w-5" />
                Yes, I'm attending!
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="lg"
            className="w-full"
            onClick={() => handleResponse("not_attending")}
            disabled={isSubmitting}
          >
            Not this event
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="lg"
            className="w-full"
            onClick={() => handleResponse("undecided")}
            disabled={isSubmitting}
          >
            I'm not sure yet
          </Button>
        </div>

        <p className="text-base-content/40 text-xs">You can update this later in your profile settings.</p>
      </div>
    </div>
  );
}
