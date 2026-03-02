import type { ReactNode } from "react";

import { draftMode } from "next/headers";

import type { Metadata } from "next";
import { AxiomWebVitals } from "next-axiom";
import { VisualEditing } from "next-sanity/visual-editing";
import { Toaster } from "sonner";

import { DisableDraftMode } from "@/components/disable-draft-mode";
import { GlobalErrorHandlers } from "@/components/global-error-handlers";
import { OneSignalInit } from "@/components/onesignal-init";
import { SegmentInit } from "@/components/segment-init";
import { VercelToolbarInject } from "@/components/vercel-toolbar";
import { APP_CONFIG } from "@/config/app-config";
import { fontVars } from "@/lib/fonts/registry";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { ReactQueryProvider } from "@/providers/query-provider";
import { ThemeBootScript } from "@/scripts/theme-boot";
import { PreferencesStoreProvider } from "@/stores/preferences/preferences-provider";

import { FeatureFlagProvider } from "./feature-flag-provider";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: APP_CONFIG.meta.title,
    template: `%s | ${APP_CONFIG.name}`,
  },
  description: APP_CONFIG.meta.description,
  metadataBase: new URL(APP_CONFIG.url),
  icons: {
    icon: [{ url: "/logo-nav.png", type: "image/png" }],
    apple: [{ url: "/logo-nav.png", type: "image/png" }],
  },
  openGraph: {
    title: APP_CONFIG.meta.title,
    description: APP_CONFIG.meta.description,
    url: APP_CONFIG.url,
    siteName: APP_CONFIG.name,
    locale: "en_US",
    type: "website",
    images: [
      {
        url: "/logo-nav.png",
        width: 512,
        height: 512,
        alt: "Camp logo",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: APP_CONFIG.meta.title,
    description: APP_CONFIG.meta.description,
    images: ["/logo-nav.png"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { theme_mode, content_layout, navbar_style, sidebar_variant, sidebar_collapsible, font } = PREFERENCE_DEFAULTS;
  return (
    <html
      lang="en"
      data-theme="lemonade"
      data-theme-mode="light"
      data-content-layout={content_layout}
      data-navbar-style={navbar_style}
      data-sidebar-variant={sidebar_variant}
      data-sidebar-collapsible={sidebar_collapsible}
      data-font={font}
      suppressHydrationWarning
    >
      <head>
        {/* Applies theme and layout preferences on load to avoid flicker and unnecessary server rerenders. */}
        <ThemeBootScript />
        {/* Givebutter donation widget */}
        <script async src="https://widgets.givebutter.com/latest.umd.cjs?acct=1ITc0Ov3e6ILK2L5&p=other" />
        {/* OneSignal push notifications SDK */}
        <script src="https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js" defer />
      </head>
      <body className={`${fontVars} min-h-screen antialiased`}>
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
              {(await draftMode()).isEnabled && (
                <>
                  {/* In dev, VercelToolbarInject already renders VisualEditing */}
                  {process.env.NODE_ENV !== "development" && <VisualEditing />}
                  <DisableDraftMode />
                </>
              )}
            </ReactQueryProvider>
          </PreferencesStoreProvider>
        </FeatureFlagProvider>
      </body>
    </html>
  );
}
