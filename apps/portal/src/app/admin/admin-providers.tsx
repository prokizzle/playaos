"use client";

import type { ReactNode } from "react";

import { ToastProvider } from "@playa-os/portal-ui/ui/toast";

import { FeatureFlagProvider } from "@/components/feature-flag-provider";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { ReactQueryProvider } from "@/providers/query-provider";
import { PreferencesStoreProvider } from "@/stores/preferences/preferences-provider";

export function AdminProviders({ children }: { children: ReactNode }) {
  const { theme_mode, content_layout, navbar_style, font } = PREFERENCE_DEFAULTS;

  return (
    <ReactQueryProvider>
      <FeatureFlagProvider>
        <PreferencesStoreProvider
          themeMode={theme_mode}
          contentLayout={content_layout}
          navbarStyle={navbar_style}
          font={font}
        >
          <ToastProvider>{children}</ToastProvider>
        </PreferencesStoreProvider>
      </FeatureFlagProvider>
    </ReactQueryProvider>
  );
}
