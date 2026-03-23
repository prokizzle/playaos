import type { ReactNode } from "react";

import type { Metadata } from "next";

import { fontVars } from "@/lib/fonts/registry";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";
import { ThemeBootScript } from "@/scripts/theme-boot";

import "./globals.css";

const PLATFORM_NAME = "PlayaOS";

export const metadata: Metadata = {
  title: {
    default: PLATFORM_NAME,
    template: `%s | ${PLATFORM_NAME}`,
  },
  description: "The operating system for Burning Man theme camps.",
  icons: {
    icon: [{ url: "/logo-nav.png", type: "image/png" }],
    apple: [{ url: "/logo-nav.png", type: "image/png" }],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { content_layout, navbar_style, sidebar_variant, sidebar_collapsible, font } = PREFERENCE_DEFAULTS;
  return (
    <html
      lang="en"
      data-theme="blackrock"
      data-theme-mode="system"
      data-content-layout={content_layout}
      data-navbar-style={navbar_style}
      data-sidebar-variant={sidebar_variant}
      data-sidebar-collapsible={sidebar_collapsible}
      data-font={font}
      suppressHydrationWarning
    >
      <head>
        <ThemeBootScript />
      </head>
      <body className={`${fontVars} min-h-screen antialiased`}>{children}</body>
    </html>
  );
}
