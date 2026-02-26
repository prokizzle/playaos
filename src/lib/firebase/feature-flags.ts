"use client";

import { createContext, useContext } from "react";

import { fetchAndActivate, getBoolean, type RemoteConfig } from "firebase/remote-config";

import { logWarning } from "@/lib/errors/logger";

import { getFirebaseRemoteConfig } from "./config";

// Default values for feature flags (used when Firebase is unavailable or in tests)
export const DEFAULT_FEATURE_FLAGS = {
  google_calendar_scheduling: false,
} as const;

export type FeatureFlag = keyof typeof DEFAULT_FEATURE_FLAGS;

// Context for feature flag overrides (useful for testing)
export const FeatureFlagContext = createContext<Record<string, boolean> | null>(null);

/**
 * Initialize Remote Config and fetch latest values.
 * Returns true if fetch was successful, false otherwise.
 */
export async function initializeFeatureFlags(): Promise<boolean> {
  const remoteConfig = getFirebaseRemoteConfig();
  if (!remoteConfig) return false;

  try {
    // Set default values
    remoteConfig.defaultConfig = DEFAULT_FEATURE_FLAGS;
    await fetchAndActivate(remoteConfig);
    return true;
  } catch (_error) {
    logWarning("Failed to fetch feature flags", { action: "initializeFeatureFlags" });
    return false;
  }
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
  } catch {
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
