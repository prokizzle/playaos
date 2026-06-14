export interface OnboardingItem {
  id: string;
  label: string;
  description: string;
  href: string;
  completed: boolean;
}

export interface OnboardingItemDef {
  id: string;
  label: string;
  description: string;
  href: string;
  excludePresets: string[];
}

export interface OnboardingCompletionCounts {
  adminCount: number;
  feeCount: number;
  givebutterCount: number;
  shiftTypeCount: number;
  docCount: number;
}
