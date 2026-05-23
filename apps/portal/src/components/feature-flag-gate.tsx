"use client";

import { type FeatureFlag, useFeatureFlag } from "@playa-os/portal-data/firebase/feature-flags";

interface FeatureFlagGateProps {
  flag: FeatureFlag;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

/**
 * Conditionally render children based on a Firebase feature flag.
 */
export function FeatureFlagGate({ flag, children, fallback = null }: FeatureFlagGateProps) {
  const enabled = useFeatureFlag(flag);
  return <>{enabled ? children : fallback}</>;
}
