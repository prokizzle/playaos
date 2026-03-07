import { UserButton } from "@clerk/nextjs";

import { requireConsoleAuth } from "@/lib/auth/console";

import { ConsoleSidebar } from "./console-sidebar";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireConsoleAuth();

  return (
    <div className="flex min-h-screen bg-base-200">
      <ConsoleSidebar />
      <div className="flex flex-1 flex-col">
        {/* Top bar (desktop) */}
        <header className="hidden h-16 items-center justify-end border-base-300 border-b bg-base-100 px-6 md:flex">
          <UserButton />
        </header>
        <main className="flex-1 p-6">
          <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:p-4">
            Skip to main content
          </a>
          <div id="main-content">{children}</div>
        </main>
      </div>
    </div>
  );
}
