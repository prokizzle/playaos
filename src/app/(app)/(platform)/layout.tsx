import { requireConsoleAuth } from "@/lib/auth/console";
import { getPlatformUser } from "@/lib/auth/platform";

import { ConsoleSidebar } from "./console-sidebar";
import { ConsoleUserButton } from "./console-user-button";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireConsoleAuth();
  const user = await getPlatformUser();

  return (
    <div className="flex min-h-screen bg-base-200">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:p-4">
        Skip to main content
      </a>
      <ConsoleSidebar
        userName={user?.firstName ? `${user.firstName} ${user.lastName}`.trim() : null}
        userEmail={user?.email ?? ""}
      />
      <div className="flex flex-1 flex-col">
        {/* Top bar (desktop) */}
        <header className="hidden h-16 items-center justify-end border-base-300 border-b bg-base-100 px-6 md:flex">
          <ConsoleUserButton
            name={user?.firstName ? `${user.firstName} ${user.lastName}`.trim() : null}
            email={user?.email ?? ""}
          />
        </header>
        <main id="main-content" className="flex-1 p-4 md:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
