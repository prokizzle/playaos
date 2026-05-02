"use client";

import { useFeatures } from "@/hooks/use-features";
import type { OrgFeature } from "@/lib/casl/abilities";
import { isFeatureEnabled } from "@/lib/casl/features";

/**
 * Gate the children on a per-org feature flag from `organizations.features`.
 *
 * Reads from FeaturesContext (populated by the portal layout) rather than
 * the CASL ability — those are separate concerns. CASL gates *role-based*
 * actions (admin can manage Member); this gates *org-level* features
 * (org has access to InventoryManagement). Pre-PLA-427 this component
 * called `useCan("access", feature)` against the CASL ability, which is
 * built from `org_abilities` (role rules) and never received the preset's
 * OrgFeature flags — so non-super_admin admins were silently denied
 * regardless of their org's actual feature toggles.
 */
export function FeatureGate({
  feature,
  children,
  fallback = null,
}: {
  feature: OrgFeature;
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const features = useFeatures();
  const allowed = isFeatureEnabled(features, feature);
  // biome-ignore lint/complexity/noUselessFragments: wrapping ReactNode in fragment is intentional for consistent return type
  return allowed ? <>{children}</> : <>{fallback}</>;
}
