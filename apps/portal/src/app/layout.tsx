import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "PlayaOS Portal",
  description: "Camp management portal",
};

/**
 * Root layout for the Portal app ({slug}.playaos.app).
 * Camp-branded shell — org theming will be resolved via API based on subdomain.
 */
const DARK_MODE_SCRIPT = `(function(){var d=window.matchMedia&&window.matchMedia("(prefers-color-scheme:dark)").matches;if(d){document.documentElement.setAttribute("data-theme","blackrock-dark");document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark"}window.matchMedia("(prefers-color-scheme:dark)").addEventListener("change",function(e){document.documentElement.setAttribute("data-theme",e.matches?"blackrock-dark":"blackrock");document.documentElement.classList.toggle("dark",e.matches);document.documentElement.style.colorScheme=e.matches?"dark":"light"})})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // TODO: Fetch org branding (name, theme, logo) from API using org context
  return (
    <html lang="en" data-theme="blackrock" data-theme-mode="system">
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: pre-hydration dark mode script */}
        <script dangerouslySetInnerHTML={{ __html: DARK_MODE_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-base-200">
        <ClerkProvider>{children}</ClerkProvider>
      </body>
    </html>
  );
}
