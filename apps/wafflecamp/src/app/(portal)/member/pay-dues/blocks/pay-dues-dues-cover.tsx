"use client";

import { RichText } from "@/components/storyblok-richtext";
import {
  CAMP_BUDGET_INFO,
  formatCurrency,
  getCampBudgetBaseContributionGap,
  getCampBudgetCostPerMember,
  getCampBudgetTotal,
} from "@/lib/content";
import type { PayDuesBlok } from "@/lib/storyblok/pay-dues";
import { blokRichText } from "@/lib/storyblok/richtext";

const DEFAULT_TITLE = "What it costs to run camp";
const DEFAULT_INTRO =
  "Before choosing a camp investment, here is the budget story. The goal is simple: cover the real cost of camp together while keeping Base Camp available for people who need it.";

export function PayDuesDuesCover({ blok }: { blok: PayDuesBlok }) {
  const title = (blok.title as string | undefined)?.trim() || DEFAULT_TITLE;
  const introHtml = blokRichText(blok, "intro", `<p>${DEFAULT_INTRO}</p>`, { trusted: true });
  const totalBudget = getCampBudgetTotal();
  const costPerMember = getCampBudgetCostPerMember();
  const baseContributionGap = getCampBudgetBaseContributionGap();

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="card-title">{title}</h2>
        <RichText html={introHtml} className="text-base-content/60 text-sm" />
      </div>

      <div className="grid grid-cols-1 gap-3 border-base-300 border-b bg-base-200/50 p-4 sm:grid-cols-3">
        <div>
          <p className="text-base-content/60 text-xs">Total camp budget</p>
          <p className="font-bold text-2xl">{formatCurrency(totalBudget)}</p>
        </div>
        <div>
          <p className="text-base-content/60 text-xs">Actual cost per member</p>
          <p className="font-bold text-2xl text-primary">{formatCurrency(costPerMember)}</p>
        </div>
        <div>
          <p className="text-base-content/60 text-xs">If everyone paid Base Camp</p>
          <p className="font-bold text-2xl">{formatCurrency(baseContributionGap)} short</p>
        </div>
      </div>

      <div className="card-body">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {CAMP_BUDGET_INFO.lineItems.map((item) => (
            <div key={item.category} className="rounded-lg bg-base-200/50 p-3">
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <h3 className="font-semibold text-sm">{item.label}</h3>
                <span className="font-medium text-sm">{formatCurrency(item.amount)}</span>
              </div>
              <progress
                className="progress progress-primary h-1.5 w-full"
                value={item.amount}
                max={totalBudget}
                aria-label={`${item.label} budget share`}
              />
              <p className="mt-2 text-base-content/60 text-xs">{item.description}</p>
            </div>
          ))}
        </div>
        <p className="text-base-content/50 text-xs">{CAMP_BUDGET_INFO.sourceNote}</p>
      </div>
    </div>
  );
}
