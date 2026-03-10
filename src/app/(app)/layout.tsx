import type { ReactNode } from "react";

import { ClerkProvider } from "@clerk/nextjs";
import { AxiomWebVitals } from "next-axiom";
import { Toaster } from "sonner";

import { GlobalErrorHandlers } from "@/components/global-error-handlers";
import { OneSignalInit } from "@/components/onesignal-init";
import { SegmentInit } from "@/components/segment-init";
import { VercelToolbarInject } from "@/components/vercel-toolbar";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { ReactQueryProvider } from "@/providers/query-provider";
import { PreferencesStoreProvider } from "@/stores/preferences/preferences-provider";

import { FeatureFlagProvider } from "../feature-flag-provider";

export default async function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { theme_mode, content_layout, navbar_style, font } = PREFERENCE_DEFAULTS;
  return (
    <ClerkProvider>
      <FeatureFlagProvider>
        <PreferencesStoreProvider
          themeMode={theme_mode}
          contentLayout={content_layout}
          navbarStyle={navbar_style}
          font={font}
        >
          <ReactQueryProvider>
            {children}
            <AxiomWebVitals />
            <Toaster />
            <GlobalErrorHandlers />
            <OneSignalInit />
            <SegmentInit />
            <VercelToolbarInject />
          </ReactQueryProvider>
        </PreferencesStoreProvider>
      </FeatureFlagProvider>
    </ClerkProvider>
  );
}
