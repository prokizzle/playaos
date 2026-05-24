"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";

export function useAction<T, Args extends unknown[]>(action: (...args: Args) => Promise<Result<T>>) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const execute = async (...args: Args): Promise<T | null> => {
    setLoading(true);
    setError(null);

    const result = await action(...args);
    setLoading(false);

    if (!result.success) {
      setError(result.error);
      return null;
    }
    return result.data;
  };

  return { execute, loading, error, clearError: () => setError(null) };
}
