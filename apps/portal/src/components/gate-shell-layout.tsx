import type { ReactNode } from "react";

export interface GateStep {
  /** 1-based position in the onboarding sequence. */
  index: number;
  total: number;
  label: string;
}

export interface GateShellLayoutProps {
  navbarLogo: ReactNode;
  userMenuSlot: ReactNode;
  /** Optional onboarding progress — shows the member where they are in the gate sequence. */
  step?: GateStep;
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
export function GateShellLayout({ navbarLogo, userMenuSlot, step, children }: GateShellLayoutProps) {
  return (
    <div className="flex min-h-screen flex-col" data-testid="gate-shell">
      <nav className="navbar sticky top-0 z-40 w-full bg-base-200">
        <div className="flex-1 px-2">{navbarLogo}</div>
        <div className="flex-none">{userMenuSlot}</div>
      </nav>
      <main className="flex-1 p-4 md:p-8">
        {step ? (
          <div className="mx-auto mb-6 max-w-2xl" data-testid="gate-progress">
            <div className="mb-2 flex items-baseline justify-between text-sm">
              <span className="font-medium text-base-content/80">{step.label}</span>
              <span className="text-base-content/60">
                Step {step.index} of {step.total}
              </span>
            </div>
            <progress className="progress progress-primary w-full" value={step.index} max={step.total} />
          </div>
        ) : null}
        {children}
      </main>
    </div>
  );
}
