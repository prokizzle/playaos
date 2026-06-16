import type { OnboardingStatus } from "@/components/dashboard/getting-started-checklist";

interface ShelterRequirement {
  id: string;
  status: string;
}

interface Input {
  gateStatuses: { shelter: { requirements: ShelterRequirement[] } };
  hasPaidDues: boolean;
  hasShelter: boolean;
}

/**
 * Reduce the various gate + dues + shelter signals into the flat status the
 * GettingStartedChecklist component consumes.
 */
export function computeOnboardingStatus({ gateStatuses, hasPaidDues, hasShelter }: Input): OnboardingStatus {
  const shelterReqs = gateStatuses.shelter.requirements;
  const ownsRvShelter = shelterReqs.some((r) => r.id === "rv_fees");
  const hasPaidRvDues = shelterReqs.find((r) => r.id === "rv_fees")?.status === "complete";

  return {
    pay_dues: hasPaidDues,
    pay_rv_dues: hasPaidRvDues ?? false,
    owns_rv_shelter: ownsRvShelter,
    has_shelter: hasShelter,
  };
}
