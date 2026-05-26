import { AdminShellLayout, Button } from "@playaos/ui-kit";
import { Building2, LayoutDashboard, Settings } from "lucide-react";
import type { Metadata } from "next";

import { signOut } from "@/app/sign-out/actions";

import "./globals.css";

export const metadata: Metadata = {
  title: "Playa OS — Platform",
  description: "Organization management console for Playa OS",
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

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
  { href: "/orgs", label: "Organizations", icon: <Building2 className="h-4 w-4" /> },
  { href: "/settings", label: "Settings", icon: <Settings className="h-4 w-4" /> },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="blackrock" data-theme-mode="system">
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: pre-hydration dark mode script */}
        <script dangerouslySetInnerHTML={{ __html: DARK_MODE_SCRIPT }} />
      </head>
      <body>
        <AdminShellLayout
          orgName="Playa OS"
          profileName="Platform Console"
          navItems={NAV_ITEMS}
          hideMemberView
          sidebarFooter={<SignOutButton />}
        >
          {children}
        </AdminShellLayout>
      </body>
    </html>
  );
}
