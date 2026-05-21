import { ClerkProvider, UserButton } from "@clerk/nextjs";
import type { Metadata } from "next";

import { PlatformMobileNav } from "@/components/mobile-nav";

import "./globals.css";

export const metadata: Metadata = {
  title: "Playa OS — Platform",
  description: "Organization management console for Playa OS",
};

const DARK_MODE_SCRIPT = `(function(){var d=window.matchMedia&&window.matchMedia("(prefers-color-scheme:dark)").matches;if(d){document.documentElement.setAttribute("data-theme","blackrock-dark");document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark"}window.matchMedia("(prefers-color-scheme:dark)").addEventListener("change",function(e){document.documentElement.setAttribute("data-theme",e.matches?"blackrock-dark":"blackrock");document.documentElement.classList.toggle("dark",e.matches);document.documentElement.style.colorScheme=e.matches?"dark":"light"})})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="blackrock" data-theme-mode="system">
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: pre-hydration dark mode script */}
        <script dangerouslySetInnerHTML={{ __html: DARK_MODE_SCRIPT }} />
      </head>
      <body>
        {/* afterSignOutUrl: middleware protects "/", so UserButton's default
            post-sign-out landing would bounce through "/" → "/login" (2 hops).
            Sending sign-outs straight to "/login" keeps the UX clean and
            avoids the visible flash. */}
        <ClerkProvider afterSignOutUrl="/login">
          <PlatformMobileNav userButtonSlot={<UserButton />} />
          <div className="flex min-h-screen bg-base-200">
            <Sidebar />
            <div className="flex flex-1 flex-col">
              <header className="hidden h-16 items-center justify-end gap-3 border-base-300 border-b bg-base-100 px-6 md:flex">
                {/* UserButton self-hides when unauthenticated; manage Account + Sign out
                    are exposed inside the dropdown using Clerk's defaults. */}
                <UserButton />
              </header>
              <main id="main-content" className="flex-1 p-4 md:p-6">
                {children}
              </main>
            </div>
          </div>
        </ClerkProvider>
      </body>
    </html>
  );
}

function Sidebar() {
  return (
    <aside className="hidden w-64 flex-col border-base-300 border-r bg-base-100 md:flex">
      <div className="flex h-16 items-center border-base-300 border-b px-6">
        <span className="font-bold text-lg">Playa OS</span>
      </div>
      <nav className="flex-1 space-y-1 p-4">
        <a href="/" className="btn btn-ghost btn-sm w-full justify-start">
          Dashboard
        </a>
        <a href="/orgs" className="btn btn-ghost btn-sm w-full justify-start">
          Organizations
        </a>
        <a href="/settings" className="btn btn-ghost btn-sm w-full justify-start">
          Settings
        </a>
      </nav>
    </aside>
  );
}
