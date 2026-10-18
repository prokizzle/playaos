"use client";
import {
  MemberOnboarding as DefaultMemberOnboarding,
  type MemberOnboardingProps,
} from "@playaos/ui-default/onboarding";

import { cn } from "./lib/cn.js";

export type { MemberOnboardingActions, MemberOnboardingProps } from "@playaos/ui-default/onboarding";

export function MemberOnboarding({ appearance, ...props }: MemberOnboardingProps) {
  return (
    <DefaultMemberOnboarding
      {...props}
      appearance={{
        ...appearance,
        classNames: {
          ...appearance?.classNames,
          root: cn("text-base-content", appearance?.classNames?.root),
          content: cn(
            "rounded-xl border border-[var(--playaos-color-border)] bg-base-100 shadow-sm",
            appearance?.classNames?.content,
          ),
        },
      }}
    />
  );
}
