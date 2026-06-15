import { headers } from "next/headers";

import { resolveOrgFromHost } from "@playa-os/portal-auth";
import { APP_ICONS, APP_MANIFEST_PATH } from "@playa-os/shared";
import type { Metadata } from "next";

import "./globals.css";

/**
 * Root layout for the Portal app ({slug}.playaos.app).
 * Camp-branded shell — org theming resolved from subdomain via x-org-host.
 */
const DARK_MODE_SCRIPT = `(function(){var d=window.matchMedia&&window.matchMedia("(prefers-color-scheme:dark)").matches;if(d){document.documentElement.setAttribute("data-theme","blackrock-dark");document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark"}window.matchMedia("(prefers-color-scheme:dark)").addEventListener("change",function(e){document.documentElement.setAttribute("data-theme",e.matches?"blackrock-dark":"blackrock");document.documentElement.classList.toggle("dark",e.matches);document.documentElement.style.colorScheme=e.matches?"dark":"light"})})()`;

export async function generateMetadata(): Promise<Metadata> {
  const headersList = await headers();
  const host = headersList.get("x-org-host") ?? headersList.get("host") ?? "";
  const org = host ? await resolveOrgFromHost(host) : null;

  if (org) {
    return {
      title: `${org.name} | PlayaOS`,
      description: org.tagline ?? org.description ?? "Camp management portal",
      manifest: APP_MANIFEST_PATH,
      icons: APP_ICONS,
    };
  }

  return {
    title: "PlayaOS Portal",
    description: "Camp management portal",
    manifest: APP_MANIFEST_PATH,
    icons: APP_ICONS,
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="blackrock" data-theme-mode="system">
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: pre-hydration dark mode script */}
        <script dangerouslySetInnerHTML={{ __html: DARK_MODE_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-base-200">{children}</body>
    </html>
  );
}
