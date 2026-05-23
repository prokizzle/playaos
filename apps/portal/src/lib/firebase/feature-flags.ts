"use client";

import { createContext, useContext } from "react";

import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { fetchAndActivate, getBoolean, type RemoteConfig } from "firebase/remote-config";

import { getFirebaseRemoteConfig } from "@/lib/firebase/config";
import { isTransientRemoteConfigFailure } from "@/lib/firebase/remote-config-errors";

// Default values for feature flags (used when Firebase is unavailable or in tests)
export const DEFAULT_FEATURE_FLAGS = {
  google_calendar_scheduling: false,
} as const;

export type FeatureFlag = keyof typeof DEFAULT_FEATURE_FLAGS;

// Context for feature flag overrides (useful for testing)
export const FeatureFlagContext = createContext<Record<string, boolean> | null>(null);

let initPromise: Promise<boolean> | null = null;

/**
 * Initialize Remote Config and fetch latest values.
 * Returns true if fetch was successful, false otherwise.
 * Transient fetch failures silently use defaults; unexpected failures warn.
 * Uses a singleton promise to prevent concurrent fetches (e.g., React StrictMode double-mount).
 */
export function initializeFeatureFlags(): Promise<boolean> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const remoteConfig = getFirebaseRemoteConfig();
    if (!remoteConfig) {
      logWarning("Firebase Remote Config unavailable — feature flags will use defaults", {
        action: "initializeFeatureFlags",
      });
      initPromise = null;
      return false;
    }

    try {
      remoteConfig.defaultConfig = DEFAULT_FEATURE_FLAGS;
      await fetchAndActivate(remoteConfig);
      return true;
    } catch (error) {
      if (!isTransientRemoteConfigFailure(error)) {
        logWarning("Failed to fetch feature flags", {
          action: "initializeFeatureFlags",
          extra: { error: error instanceof Error ? error.message : String(error) },
        });
      }
      initPromise = null;
      return false;
    }
  })();

  return initPromise;
}

/**
 * Get a feature flag value from Remote Config.
 * Falls back to default value if Remote Config is unavailable.
 */
export function getFeatureFlag(flag: FeatureFlag, remoteConfig?: RemoteConfig | null): boolean {
  const config = remoteConfig ?? getFirebaseRemoteConfig();
  if (!config) {
    return DEFAULT_FEATURE_FLAGS[flag];
  }

  try {
    return getBoolean(config, flag);
  } catch (error) {
    logWarning("Failed to read feature flag, using default", {
      action: "getFeatureFlag",
      extra: { flag, error: error instanceof Error ? error.message : String(error) },
    });
    return DEFAULT_FEATURE_FLAGS[flag];
  }
}

/**
 * Hook to get a feature flag value.
 * Respects context overrides for testing.
 */
export function useFeatureFlag(flag: FeatureFlag): boolean {
  const overrides = useContext(FeatureFlagContext);

  // If we have context overrides (e.g., in tests), use those
  if (overrides !== null && flag in overrides) {
    return overrides[flag];
  }

  return getFeatureFlag(flag);
}
