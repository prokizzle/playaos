"use client";

import Link from "next/link";

import type { OnboardingItem } from "@playa-os/portal-data/onboarding/progress";
import { Button } from "@playaos/ui-kit";
import { Check, Circle } from "lucide-react";

interface OnboardingChecklistActions {
  dismiss: (formData: FormData) => void;
}

interface OnboardingChecklistProps {
  items: OnboardingItem[];
  actions: OnboardingChecklistActions;
}

export function OnboardingChecklist({ items, actions }: OnboardingChecklistProps) {
  const completedCount = items.filter((i) => i.completed).length;
  const totalCount = items.length;
  const progress = totalCount > 0 ? (completedCount / totalCount) * 100 : 0;

  return (
    <div className="card border border-primary/20 bg-base-100 shadow-sm">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title text-lg">Getting Started</h2>
          <span className="text-base-content/60 text-sm">
            {completedCount} of {totalCount} complete
          </span>
        </div>

        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-base-300">
          <div
            className="h-full rounded-full bg-primary transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>

        <div className="mt-4 space-y-1">
          {items.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              data-completed={String(item.completed)}
              className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-base-200"
            >
              {item.completed ? (
                <Check className="h-5 w-5 shrink-0 text-success" />
              ) : (
                <Circle className="h-5 w-5 shrink-0 text-base-content/30" />
              )}
              <div className="flex-1">
                <p className={item.completed ? "text-base-content/50 text-sm line-through" : "font-medium text-sm"}>
                  {item.label}
                </p>
                {!item.completed && <p className="text-base-content/50 text-xs">{item.description}</p>}
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-2 text-center">
          <form action={actions.dismiss}>
            <Button type="submit" variant="ghost" size="sm" className="cursor-pointer text-base-content/40">
              I'll set up later
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
