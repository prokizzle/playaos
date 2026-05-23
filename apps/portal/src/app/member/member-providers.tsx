"use client";

import type { ReactNode } from "react";

import { FeatureFlagProvider } from "@/components/feature-flag-provider";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { PreferencesStoreProvider } from "@/stores/preferences/preferences-provider";

export function MemberProviders({ children }: { children: ReactNode }) {
  const { theme_mode, content_layout, navbar_style, font } = PREFERENCE_DEFAULTS;

  return (
    <FeatureFlagProvider>
      <PreferencesStoreProvider
        themeMode={theme_mode}
        contentLayout={content_layout}
        navbarStyle={navbar_style}
        font={font}
      >
        {children}
      </PreferencesStoreProvider>
    </FeatureFlagProvider>
  );
}
