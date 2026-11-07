import Link from "next/link";

import { Button } from "@playaos/ui-kit";

interface Props {
  firstName: string;
  daysToGate: number | null;
  /** Null when no scope is rendered: the dues prompt is hidden rather than guessed. */
  hasPaidDues: boolean | null;
}

/**
 * Gradient welcome header shown above the profile card. CTA varies by dues
 * status; the "View Shifts" button is always present as a secondary action.
 */
export function HeroWelcome({ firstName, daysToGate, hasPaidDues }: Props) {
  return (
    <div className="flex items-center justify-between overflow-hidden rounded-xl bg-gradient-to-br from-primary/20 to-secondary/20 p-6">
      <div>
        <h1 className="font-bold text-3xl">Welcome back, {firstName}!</h1>
        {daysToGate !== null ? (
          <p className="text-base-content/60">
            {daysToGate} day{daysToGate === 1 ? "" : "s"} to gate
          </p>
        ) : (
          <p className="text-base-content/60">Here&apos;s your camp status</p>
        )}
        <div className="mt-3 flex gap-2">
          {hasPaidDues === false && (
            <Button asChild variant="primary" size="sm">
              <Link href="/member/pay-dues">Pay Dues</Link>
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <Link href="/member/shifts">View Shifts</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
