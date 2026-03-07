"use client";

import { useCan } from "@/hooks/use-ability";
import type { OrgFeature } from "@/lib/casl/abilities";

export function FeatureGate({
  feature,
  children,
  fallback = null,
}: {
  feature: OrgFeature;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const allowed = useCan("access", feature);
  // biome-ignore lint/complexity/noUselessFragments: wrapping ReactNode in fragment is intentional for consistent return type
  return allowed ? <>{children}</> : <>{fallback}</>;
}
