"use client";
import { createContext, type ReactNode, useContext } from "react";

import type { MemberGateId } from "@playaos/api-client";

export interface OnboardingAppearance {
  campName?: string;
  artwork?: Partial<Record<MemberGateId, ReactNode>>;
  titles?: Partial<Record<MemberGateId, string>>;
  descriptions?: Partial<Record<MemberGateId, string>>;
  classNames?: { root?: string; header?: string; content?: string; progress?: string };
}
export interface OnboardingErrorContext {
  action: string;
  extra?: Record<string, unknown>;
}
export const GateNavigationContext = createContext<{
  refresh: () => Promise<boolean>;
  year: number;
  campName: string;
  titles: NonNullable<OnboardingAppearance["titles"]>;
  descriptions: NonNullable<OnboardingAppearance["descriptions"]>;
  reportError: (error: unknown, context: OnboardingErrorContext) => void;
} | null>(null);
export function useOnboardingNavigation() {
  const value = useContext(GateNavigationContext);
  if (!value) throw new Error("Gate components must be rendered within MemberOnboarding");
  return value;
}
