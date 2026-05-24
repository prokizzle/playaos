"use client";

import { useState } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import type { AttendanceResponse } from "@playa-os/portal-data/queries/camp-years";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { PartyPopper } from "lucide-react";

export interface AttendanceGateActions {
  setAttendanceResponse: (response: AttendanceResponse) => Promise<Result<void>>;
}

export function AttendanceGate({
  memberName,
  actions,
  logoSrc,
}: {
  memberName: string;
  actions: AttendanceGateActions;
  logoSrc?: string;
}) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const year = new Date().getFullYear();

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
            Before we get started, we need to know — are you joining us for camp {year}?
          </p>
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
            className="btn btn-primary btn-lg w-full"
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
            className="btn btn-outline btn-lg w-full"
          >
            Not this year
          </button>

          <button
            type="button"
            onClick={() => handleResponse("undecided")}
            disabled={isSubmitting}
            className="btn btn-ghost btn-lg w-full"
          >
            I'm not sure yet
          </button>
        </div>

        <p className="text-base-content/40 text-xs">You can update this later in your profile settings.</p>
      </div>
    </div>
  );
}
