import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { accentContent, readSiteConfig } from "@/lib/config";

import "./globals.css";

export function generateMetadata(): Metadata {
  const site = readSiteConfig();
  return {
    metadataBase: new URL(site.siteUrl),
    title: { default: site.campName, template: `%s · ${site.campName}` },
    description: `${site.campName}: dates, events and how to join.`,
  };
}

export default function RootLayout({ children }: { children: ReactNode }) {
  const site = readSiteConfig();
  // The accent comes from the environment at request time, so it is set as a CSS variable here
  // rather than compiled into the stylesheet.
  const theme = {
    "--color-primary": site.accent,
    "--color-primary-content": accentContent(site.accent),
  } as CSSProperties;
  return (
    <html lang="en" data-theme="camp" style={theme}>
      <body className="flex min-h-screen flex-col text-base-content antialiased">
        <SiteHeader campName={site.campName} />
        <main className="mx-auto w-full max-w-5xl flex-1 px-5 pb-20 pt-10">{children}</main>
        <SiteFooter campName={site.campName} />
      </body>
    </html>
  );
}
