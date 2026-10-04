import { headers } from "next/headers";

import { APP_ICONS, APP_MANIFEST_PATH } from "@playa-os/shared";
import type { Metadata } from "next";

import { fontVars } from "@/lib/fonts/registry";
import { getOrgForHost } from "@/lib/org-for-host";
import { PREFERENCE_DEFAULTS } from "@/lib/preferences/preferences-config";

import "./globals.css";

/**
 * Root layout for the Portal app ({slug}.playaos.app).
 * Camp-branded shell — org theming resolved from subdomain via x-org-host.
 */
const DARK_MODE_SCRIPT = `(function(){var d=window.matchMedia&&window.matchMedia("(prefers-color-scheme:dark)").matches;if(d){document.documentElement.setAttribute("data-theme","blackrock-dark");document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark"}window.matchMedia("(prefers-color-scheme:dark)").addEventListener("change",function(e){document.documentElement.setAttribute("data-theme",e.matches?"blackrock-dark":"blackrock");document.documentElement.classList.toggle("dark",e.matches);document.documentElement.style.colorScheme=e.matches?"dark":"light"})})()`;

// Restore the saved font preference (client-cookie `font=<FontKey>`) before
// hydration so the user's pick survives a full reload instead of flashing the
// default. Invalid values are clamped later by the preferences provider.
const FONT_BOOT_SCRIPT = `(function(){try{var c=document.cookie.split("; ").find(function(r){return r.indexOf("font=")===0});if(c){document.documentElement.setAttribute("data-font",c.split("=")[1])}}catch(e){}})()`;

export async function generateMetadata(): Promise<Metadata> {
  const headersList = await headers();
  const host = headersList.get("x-org-host") ?? headersList.get("host") ?? "";

  let org: Awaited<ReturnType<typeof getOrgForHost>>;
  try {
    org = host ? await getOrgForHost(host) : null;
  } catch {
    // Pooler stall — fall back to neutral metadata so pages can render their
    // own fallback instead of the request 500ing on this shared metadata path.
    org = null;
  }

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
    <html lang="en" data-theme="blackrock" data-theme-mode="system" data-font={PREFERENCE_DEFAULTS.font}>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: pre-hydration dark mode script */}
        <script dangerouslySetInnerHTML={{ __html: DARK_MODE_SCRIPT }} />
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: pre-hydration font preference restore */}
        <script dangerouslySetInnerHTML={{ __html: FONT_BOOT_SCRIPT }} />
      </head>
      <body className={`${fontVars} playa-app min-h-screen bg-base-200`}>{children}</body>
    </html>
  );
}
