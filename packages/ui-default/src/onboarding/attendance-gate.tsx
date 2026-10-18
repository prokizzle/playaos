"use client";

import { useState } from "react";

import { PartyPopper } from "lucide-react";

import type { AttendanceResponse, Result } from "./contracts";
import { useOnboardingNavigation as useRouter } from "./flow-context";

export interface AttendanceGateActions {
  setAttendanceResponse: (response: AttendanceResponse) => Promise<Result<void>>;
}

interface AttendanceGateProps {
  memberName: string;
  /** Current camp-year attendance state. null/undefined = never answered;
   *  'undecided' / 'not_attending' = answered but not committed, gate stays up
   *  so the member can update without digging through profile settings.
   *  'attending' should never be passed (parent layout skips the gate in that
   *  case). */
  currentResponse?: AttendanceResponse | null;
  actions: AttendanceGateActions;
}

function copyForResponse(currentResponse: AttendanceResponse | null | undefined, year: number, campName: string) {
  if (currentResponse === "undecided") {
    return {
      heading: "You're marked as undecided",
      body: `When your plans firm up, let us know whether you're joining us for ${campName} ${year}. We need a "yes" to unlock the rest of the portal.`,
    };
  }
  if (currentResponse === "not_attending") {
    return {
      heading: "You said you're not coming this year",
      body: `If your plans changed and you'd like to attend ${campName} ${year}, update your answer below.`,
    };
  }
  return {
    heading: "Welcome back",
    body: `Before we get started, we need to know — are you joining us for ${campName} ${year}?`,
  };
}

function buttonClass(active: boolean, base: string, activeClass: string): string {
  return `${base} ${active ? activeClass : ""}`.trim();
}

export function AttendanceGate({ memberName, currentResponse, actions }: AttendanceGateProps) {
  const router = useRouter();
  const { year, campName } = router;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = copyForResponse(currentResponse, year, campName);

  async function handleResponse(response: AttendanceResponse) {
    setIsSubmitting(true);
    setError(null);
    const result = await actions.setAttendanceResponse(response);
    setIsSubmitting(false);
    if (result.success) {
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex items-center justify-center">
      <div className="max-w-md space-y-6 text-center">
        <div>
          <h1 className="font-bold text-2xl">{router.titles.attendance ?? copy.heading}</h1>
          {memberName && <p className="mt-1 text-base-content/80">Hi, {memberName}!</p>}
          <p className="mt-2 text-base-content/60">{router.descriptions.attendance ?? copy.body}</p>
        </div>

        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => handleResponse("attending")}
            disabled={isSubmitting}
            className={buttonClass(
              currentResponse === "attending",
              "btn btn-primary btn-lg w-full",
              "ring-2 ring-primary-focus ring-offset-2",
            )}
          >
            {isSubmitting ? (
              <span className="loading loading-spinner" />
            ) : (
              <>
                <PartyPopper className="h-5 w-5" />
                Yes, I'm attending!
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleResponse("not_attending")}
            disabled={isSubmitting}
            className={buttonClass(
              currentResponse === "not_attending",
              "btn btn-outline btn-lg w-full",
              "ring-2 ring-base-content/40",
            )}
          >
            {currentResponse === "not_attending" ? "Still not attending" : "Not this year"}
          </button>

          <button
            type="button"
            onClick={() => handleResponse("undecided")}
            disabled={isSubmitting}
            className={buttonClass(
              currentResponse === "undecided",
              "btn btn-ghost btn-lg w-full",
              "ring-2 ring-base-content/40",
            )}
          >
            {currentResponse === "undecided" ? "Still not sure" : "I'm not sure yet"}
          </button>
        </div>

        <p className="text-base-content/40 text-xs">
          You can revisit this from your profile any time after picking "attending".
        </p>
      </div>
    </div>
  );
}
