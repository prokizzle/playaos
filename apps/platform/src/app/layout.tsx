import { APP_ICONS, APP_MANIFEST_PATH } from "@playa-os/shared";
import { AdminShellLayout, Button } from "@playaos/ui-kit";
import type { Metadata } from "next";

import { signOut } from "@/app/sign-out/actions";
import { PlatformNav } from "@/components/platform-nav";

import "./globals.css";

export const metadata: Metadata = {
  title: "PlayaOS — Platform",
  description: "Organization management console for PlayaOS",
  manifest: APP_MANIFEST_PATH,
  icons: APP_ICONS,
};

const DARK_MODE_SCRIPT = `(function(){var d=window.matchMedia&&window.matchMedia("(prefers-color-scheme:dark)").matches;if(d){document.documentElement.setAttribute("data-theme","blackrock-dark");document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark"}window.matchMedia("(prefers-color-scheme:dark)").addEventListener("change",function(e){document.documentElement.setAttribute("data-theme",e.matches?"blackrock-dark":"blackrock");document.documentElement.classList.toggle("dark",e.matches);document.documentElement.style.colorScheme=e.matches?"dark":"light"})})()`;

function SignOutButton() {
  return (
    <form action={signOut}>
      <Button type="submit" variant="ghost">
        Sign out
      </Button>
    </form>
  );
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="blackrock" data-theme-mode="system">
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: pre-hydration dark mode script */}
        <script dangerouslySetInnerHTML={{ __html: DARK_MODE_SCRIPT }} />
      </head>
      <body>
        <AdminShellLayout
          orgName="PlayaOS"
          profileName="Platform Console"
          navSlot={<PlatformNav />}
          hideMemberView
          sidebarFooter={<SignOutButton />}
        >
          {children}
        </AdminShellLayout>
      </body>
    </html>
  );
}
