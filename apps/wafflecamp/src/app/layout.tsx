import type { ReactNode } from "react";

import type { Metadata } from "next";
import { Toaster } from "sonner";

import { GlobalErrorHandlers } from "@/components/global-error-handlers";
import { APP_CONFIG } from "@/config/app-config";
import { fontVars } from "@/lib/fonts/registry";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { getJsonLdScriptHtml } from "@/lib/security/html";
import { ReactQueryProvider } from "@/providers/query-provider";
import { ThemeBootScript } from "@/scripts/theme-boot";
import { PreferencesStoreProvider } from "@/stores/preferences/preferences-provider";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: APP_CONFIG.meta.title,
    template: `%s | ${APP_CONFIG.name}`,
  },
  description: APP_CONFIG.meta.description,
  metadataBase: new URL(APP_CONFIG.url),
  icons: {
    icon: [{ url: "/icon.webp", type: "image/webp" }],
    apple: [{ url: "/apple-icon.webp", type: "image/webp" }],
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
        url: "/wafflecamp.webp",
        width: 512,
        height: 512,
        alt: "Waffles & House logo",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: APP_CONFIG.meta.title,
    description: APP_CONFIG.meta.description,
    images: ["/wafflecamp.webp"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${APP_CONFIG.url}/#organization`,
      name: APP_CONFIG.name,
      url: APP_CONFIG.url,
      logo: {
        "@type": "ImageObject",
        url: `${APP_CONFIG.url}/wafflecamp.webp`,
      },
      description: APP_CONFIG.meta.description,
    },
    {
      "@type": "WebSite",
      "@id": `${APP_CONFIG.url}/#website`,
      url: APP_CONFIG.url,
      name: APP_CONFIG.name,
      publisher: { "@id": `${APP_CONFIG.url}/#organization` },
    },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { theme_mode, theme_preset, content_layout, navbar_style, sidebar_variant, sidebar_collapsible, font } =
    PREFERENCE_DEFAULTS;
  return (
    <html
      lang="en"
      data-theme="waffles-light"
      data-theme-mode="light"
      data-theme-preset={theme_preset}
      data-content-layout={content_layout}
      data-navbar-style={navbar_style}
      data-sidebar-variant={sidebar_variant}
      data-sidebar-collapsible={sidebar_collapsible}
      data-font={font}
      suppressHydrationWarning
    >
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD is serialized with getJsonLdScriptHtml */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: getJsonLdScriptHtml(jsonLd) }} />
        {/* Applies theme and layout preferences on load to avoid flicker and unnecessary server rerenders. */}
        <ThemeBootScript />
        {/* Givebutter donation widget */}
        <script async src="https://widgets.givebutter.com/latest.umd.cjs?acct=1ITc0Ov3e6ILK2L5&p=other" />
      </head>
      <body className={`${fontVars} min-h-screen antialiased`}>
        <PreferencesStoreProvider
          themeMode={theme_mode}
          themePreset={theme_preset}
          contentLayout={content_layout}
          navbarStyle={navbar_style}
          font={font}
        >
          <ReactQueryProvider>
            {children}
            <Toaster />
            <GlobalErrorHandlers />
          </ReactQueryProvider>
        </PreferencesStoreProvider>
      </body>
    </html>
  );
}
