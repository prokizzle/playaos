import type { ReactNode } from "react";

export interface GateShellLayoutProps {
  navbarLogo: ReactNode;
  userMenuSlot: ReactNode;
  children: ReactNode;
}

/**
 * Minimal layout shell for onboarding gates.
 *
 * Renders a persistent top navbar with the camp logo and UserMenu,
 * but no sidebar, no drawer, and no navigation. Used when a member
 * has not yet completed onboarding (attendance, documents, profile,
 * or shelter wizard).
 */
export function GateShellLayout({ navbarLogo, userMenuSlot, children }: GateShellLayoutProps) {
  return (
    <div className="flex min-h-screen flex-col" data-testid="gate-shell">
      <nav className="navbar sticky top-0 z-40 w-full bg-base-200">
        <div className="flex-1 px-2">{navbarLogo}</div>
        <div className="flex-none">{userMenuSlot}</div>
      </nav>
      <main className="flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}
