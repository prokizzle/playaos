"use client";

import { AbilityProvider } from "@/hooks/use-ability";
import { buildOrgAbility } from "@/lib/casl/build-ability";

type AbilityRule = { action: string; subject: string; inverted?: boolean };

export function PortalAbilityProvider({ rules, children }: { rules: AbilityRule[]; children: React.ReactNode }) {
  const ability = buildOrgAbility("", rules);
  return <AbilityProvider value={ability}>{children}</AbilityProvider>;
}
