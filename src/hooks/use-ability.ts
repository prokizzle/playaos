"use client";

import { createContext, useContext } from "react";

import {
  type AppAbility,
  createAppAbility,
  type OrgAction,
  type OrgFeature,
  type OrgSubject,
} from "@/lib/casl/abilities";

const AbilityContext = createContext<AppAbility>(createAppAbility());

export const AbilityProvider = AbilityContext.Provider;

export function useAbility() {
  return useContext(AbilityContext);
}

export function useCan(action: OrgAction, subject: OrgFeature | OrgSubject): boolean {
  const ability = useAbility();
  return ability.can(action, subject);
}
