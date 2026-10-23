"use client";

import { useState } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import { PartyPopper } from "lucide-react";

import type { Result } from "@/lib/errors/result";
import type { AttendanceResponse } from "@/lib/queries/camp-years";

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

function copyForResponse(currentResponse: AttendanceResponse | null | undefined, year: number) {
  if (currentResponse === "undecided") {
    return {
      heading: "You're marked as undecided",
      body: `When your plans firm up, let us know whether you're joining us for Waffles & House ${year}. We need a "yes" to unlock the rest of the portal.`,
    };
  }
  if (currentResponse === "not_attending") {
    return {
      heading: "You said you're not coming this year",
      body: `If your plans changed and you'd like to attend Waffles & House ${year}, update your answer below.`,
    };
  }
  return {
    heading: "Welcome back",
    body: `Before we get started, we need to know — are you joining us for Waffles & House ${year}?`,
  };
}

function buttonClass(active: boolean, base: string, activeClass: string): string {
  return `${base} ${active ? activeClass : ""}`.trim();
}

export function AttendanceGate({ memberName, currentResponse, actions }: AttendanceGateProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const year = new Date().getFullYear();
  const copy = copyForResponse(currentResponse, year);

  async function handleResponse(response: AttendanceResponse) {
    setIsSubmitting(true);
    setError(null);
    const result = await actions.setAttendanceResponse(response);
    if (result.success) {
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="max-w-md space-y-6 text-center">
        <div className="flex justify-center">
          <Image
            src="/images/mascots/acid-cat-bg3.webp"
            alt=""
            width={1024}
            height={1024}
            className="fade-in h-48 w-48 animate-in object-contain drop-shadow-xl duration-700 sm:h-64 sm:w-64"
            priority
          />
        </div>

        <div>
          <h1 className="font-bold text-2xl">{copy.heading}</h1>
          {memberName && <p className="mt-1 text-base-content/80">Hi, {memberName}!</p>}
          <p className="mt-2 text-base-content/60">{copy.body}</p>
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
