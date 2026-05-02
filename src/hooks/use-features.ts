"use client";

import { createContext, useContext } from "react";

/**
 * Client-side context for `organizations.features` jsonb. Populated once at
 * portal layout mount and read by `<FeatureGate>` (and any other client
 * component that needs to gate on per-org toggles).
 *
 * Default value is `{}` — meaning a component rendered outside the provider
 * sees "no flag set" → `isFeatureEnabled` returns true → gate passes.
 *
 * This is **deliberate fail-open** for the UI gate. Two reasons:
 *   1. Consistency with `isFeatureEnabled` itself (absent flag = allowed),
 *      so legacy orgs and components-outside-the-portal-tree behave the same.
 *   2. The real enforcement happens in server-side page redirects and action
 *      guards (PLA-238 Phase 3). FeatureGate hides nav and conditional UI;
 *      it is not a security boundary. A wiring miss surfaces as a feature
 *      that's visible-but-can't-do-anything, not unauthorized access.
 *
 * If we ever need fail-closed at the UI layer, this default should change
 * AND every component-test setup using FeatureGate without a provider would
 * need explicit wrapping. File a follow-up if that becomes desired.
 */
const FeaturesContext = createContext<Record<string, unknown>>({});

export const FeaturesProvider = FeaturesContext.Provider;

export function useFeatures(): Record<string, unknown> {
  return useContext(FeaturesContext);
}
