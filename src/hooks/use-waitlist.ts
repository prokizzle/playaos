"use client";

import { useCallback, useState } from "react";

import { useWaitlist } from "@clerk/nextjs";
import { logError } from "@playa-os/portal-infra/errors/logger";

type WaitlistStatus = "idle" | "loading" | "success" | "error";

interface UseWaitlistJoinReturn {
  joinWaitlist: (email: string) => Promise<void>;
  status: WaitlistStatus;
  error: string | null;
}

export function useWaitlistJoin(): UseWaitlistJoinReturn {
  const { waitlist, errors, fetchStatus } = useWaitlist();
  const [localError, setLocalError] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<WaitlistStatus>("idle");

  const clerkError =
    errors?.global?.[0]?.longMessage ??
    errors?.global?.[0]?.message ??
    errors?.fields?.emailAddress?.longMessage ??
    errors?.fields?.emailAddress?.message ??
    null;

  const error = clerkError ?? localError;

  function deriveStatus(): WaitlistStatus {
    if (fetchStatus === "fetching") return "loading";
    if (localStatus !== "idle") return localStatus;
    if (clerkError) return "error";
    return "idle";
  }

  const status = deriveStatus();

  const joinWaitlist = useCallback(
    async (emailAddress: string) => {
      if (!waitlist) return;

      setLocalStatus("loading");
      setLocalError(null);

      try {
        const { error: joinError } = await waitlist.join({ emailAddress });

        if (joinError) {
          logError(new Error(joinError.longMessage ?? joinError.message), {
            action: "joinWaitlist",
          });
          setLocalStatus("error");
          setLocalError(joinError.longMessage ?? joinError.message);
          return;
        }

        setLocalStatus("success");
      } catch (err) {
        logError(err instanceof Error ? err : new Error(String(err)), {
          action: "joinWaitlist",
        });
        setLocalStatus("error");
        setLocalError("An unexpected error occurred. Please try again.");
      }
    },
    [waitlist],
  );

  return { joinWaitlist, status, error };
}
