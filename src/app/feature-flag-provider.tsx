"use client";

import { useEffect, useState } from "react";

import { FeatureFlagContext, initializeFeatureFlags } from "@playa-os/portal-data/firebase/feature-flags";

interface FeatureFlagProviderProps {
  children: React.ReactNode;
  /** Override flags for testing - when provided, Firebase is not initialized */
  overrides?: Record<string, boolean>;
}

/**
 * Provider for feature flags using Firebase Remote Config.
 * Wraps the app and initializes Remote Config on mount.
 *
 * For testing, pass `overrides` prop to bypass Firebase entirely.
 */
export function FeatureFlagProvider({ children, overrides }: FeatureFlagProviderProps) {
  const [_isInitialized, setIsInitialized] = useState(!!overrides);

  useEffect(() => {
    // Skip Firebase initialization if overrides are provided (for testing)
    if (overrides) {
      setIsInitialized(true);
      return;
    }

    initializeFeatureFlags().finally(() => setIsInitialized(true));
  }, [overrides]);

  // Always render children - feature flags will use defaults until initialized
  // This prevents layout shift and ensures SSR compatibility
  return <FeatureFlagContext.Provider value={overrides ?? null}>{children}</FeatureFlagContext.Provider>;
}
