"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

export function useSettingsForm<T>(
  action: (input: T) => Promise<{ success: boolean; error?: string }>,
  fallbackError = "Failed to save",
) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const submit = (input: T) => {
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      try {
        const result = await action(input);
        if (result.success) {
          setSuccess(true);
          router.refresh();
        } else {
          setError(result.error ?? fallbackError);
        }
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });
  };

  return { isPending, error, success, submit };
}
