"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button, Card, cardHover, cn } from "@playaos/ui-kit";

export interface AvailableShift {
  id: string;
  shiftTypeName: string;
  shiftDate: string;
  startTime: string;
  endTime: string;
  currentSignups: number;
  maxSlots: number | null;
  isFull: boolean;
  isEligible: boolean;
  isSignedUp: boolean;
  signupId: string | null;
}

interface AvailableShiftsProps {
  eventId: string;
  shifts: AvailableShift[];
  actions: {
    signUp: (eventId: string, shiftId: string) => Promise<{ success: boolean; error?: string }>;
    cancel: (eventId: string, signupId: string) => Promise<{ success: boolean; error?: string }>;
  };
}

function formatDate(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export function AvailableShifts({ eventId, shifts, actions }: AvailableShiftsProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function run(id: string, action: () => Promise<{ success: boolean; error?: string }>) {
    setBusyId(id);
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.success) {
          router.refresh();
        } else {
          setError(result.error ?? "Something went wrong. Please try again.");
        }
      } catch {
        setError("Something went wrong. Please try again.");
      } finally {
        setBusyId(null);
      }
    });
  }

  const spinner = <span className="loading loading-spinner loading-sm" />;

  return (
    <Card title="Available Shifts" subtitle="Sign up for shifts that fit your schedule">
      {error && (
        <div role="alert" className="alert alert-error mb-4">
          <span>{error}</span>
        </div>
      )}

      {shifts.length === 0 ? (
        <p className="text-base-content/60">No open shifts available right now.</p>
      ) : (
        <div className="space-y-3">
          {shifts.map((shift) => {
            const isBusy = pending && busyId === shift.id;
            return (
              <div
                key={shift.id}
                className={cn("flex items-center justify-between gap-4 rounded border p-4", cardHover)}
              >
                <div>
                  <p className="font-medium text-lg">{shift.shiftTypeName}</p>
                  <p className="text-base-content/60">{formatDate(shift.shiftDate)}</p>
                  <p className="text-base-content/60 text-sm">
                    {shift.startTime?.slice(0, 5)} - {shift.endTime?.slice(0, 5)} · {shift.currentSignups}/
                    {shift.maxSlots ?? "∞"} filled
                  </p>
                </div>

                {shift.isSignedUp && shift.signupId ? (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={isBusy}
                    loadingLabel={spinner}
                    disabled={pending}
                    onClick={() => run(shift.id, () => actions.cancel(eventId, shift.signupId as string))}
                  >
                    Cancel
                  </Button>
                ) : !shift.isEligible ? (
                  <span className="badge badge-ghost whitespace-nowrap">Outside your dates</span>
                ) : shift.isFull ? (
                  <span className="badge badge-ghost">Full</span>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={isBusy}
                    loadingLabel={spinner}
                    disabled={pending}
                    onClick={() => run(shift.id, () => actions.signUp(eventId, shift.id))}
                  >
                    Sign up
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
