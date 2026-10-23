import { Target } from "lucide-react";

const TARGET_BUDGET_GOAL = 80_000;
const CAMP_TENT_GOAL = 18_000;

interface AdminGoalsProps {
  targetBudget: number;
  campTent: number;
}

function formatCurrency(n: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
}

export function AdminGoals({ targetBudget, campTent }: AdminGoalsProps) {
  const budgetPct = Math.min(Math.round((targetBudget / TARGET_BUDGET_GOAL) * 100), 100);
  const tentPct = Math.min(Math.round((campTent / CAMP_TENT_GOAL) * 100), 100);

  return (
    <div className="card border border-success/30 bg-success/10 shadow">
      <div className="card-body border-success/20 border-b">
        <div className="flex items-center gap-2">
          <Target className="h-5 w-5 text-success" aria-hidden />
          <h2 className="font-semibold text-base-content text-lg">Goals</h2>
        </div>
        <p className="text-base-content/70 text-sm">Financial progress toward camp targets.</p>
      </div>
      <div className="card-body space-y-5">
        <div>
          <div className="mb-1 flex items-baseline justify-between">
            <span className="font-medium text-base-content text-sm">Target Budget</span>
            <span className="text-base-content/60 text-xs">
              {formatCurrency(targetBudget)} / {formatCurrency(TARGET_BUDGET_GOAL)}
            </span>
          </div>
          <progress className="progress progress-success w-full" value={budgetPct} max={100} />
          <p className="mt-0.5 text-base-content/50 text-xs">{budgetPct}% of goal reached</p>
        </div>

        <div>
          <div className="mb-1 flex items-baseline justify-between">
            <span className="font-medium text-base-content text-sm">Camp Tent</span>
            <span className="text-base-content/60 text-xs">
              {formatCurrency(campTent)} / {formatCurrency(CAMP_TENT_GOAL)}
            </span>
          </div>
          <progress className="progress progress-success w-full" value={tentPct} max={100} />
          <p className="mt-0.5 text-base-content/50 text-xs">{tentPct}% of goal reached</p>
        </div>
      </div>
    </div>
  );
}
