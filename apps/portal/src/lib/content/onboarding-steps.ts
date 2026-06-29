/**
 * Onboarding steps configuration
 *
 * Defines the checklist items shown to newly approved members,
 * with importance tiers to distinguish required vs recommended vs optional items.
 */

// ---------------------------------------------------------------------------
// Importance Tiers
// ---------------------------------------------------------------------------

export type OnboardingTier = "critical" | "recommended" | "optional";

export interface OnboardingStep {
  id: string;
  title: string;
  description: string;
  tier: OnboardingTier;
  /** Whether this step is tracked in the database */
  trackable: boolean;
  /** The profile column that tracks completion (if trackable) */
  trackingColumn?: string;
  /** URL for the action (can be internal path or external URL) */
  actionUrl?: string;
  /** Label for the action button */
  actionLabel?: string;
  /** Whether the URL comes from camp_settings table */
  urlFromSettings?: string;
  /** Icon name (lucide icon) */
  icon: string;
}

// ---------------------------------------------------------------------------
// Onboarding Steps Configuration
// ---------------------------------------------------------------------------

export const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: "pay_dues",
    title: "Pay Your Dues",
    description: "Sliding scale dues. This secures your spot on the roster.",
    tier: "critical",
    trackable: true,
    trackingColumn: "has_paid_base_dues",
    actionUrl: "/member/pay-dues",
    actionLabel: "Pay Now",
    icon: "credit-card",
  },
  {
    id: "set_up_shelter",
    title: "Set Up Your Shelter",
    description: "Choose your shelter type and configure your sleeping setup.",
    tier: "critical",
    trackable: true,
    trackingColumn: "has_shelter",
    actionUrl: "/member/shelter",
    actionLabel: "Set Up",
    icon: "tent",
  },
  {
    id: "join_whatsapp",
    title: "Join Camp WhatsApp",
    description: "Chat with campmates, share resources, and get important updates.",
    tier: "optional",
    trackable: false,
    urlFromSettings: "whatsapp_invite_url",
    actionLabel: "Join",
    icon: "message-circle",
  },
  {
    id: "read_meownual",
    title: "Read the camp manual",
    description: "Our operations guide — everything you need to know about how camp runs.",
    tier: "optional",
    trackable: false,
    actionUrl: "/member/documents",
    actionLabel: "Read",
    icon: "book-open",
  },
  {
    id: "follow_instagram",
    title: "Follow Us on Instagram",
    description: "Stay connected for updates and camp vibes.",
    tier: "optional",
    trackable: false,
    urlFromSettings: "instagram_url",
    actionLabel: "Follow",
    icon: "instagram",
  },
  {
    id: "browse_marketplace",
    title: "Browse the Marketplace",
    description: "Community classifieds — find gear, share resources, and connect with campmates.",
    tier: "optional",
    trackable: false,
    // Same env as the member nav's Marketplace link (full URL); unset ⇒ omitted.
    actionUrl: process.env.NEXT_PUBLIC_MARKETPLACE_URL,
    actionLabel: "Browse",
    icon: "shopping-bag",
  },
] as const;

// ---------------------------------------------------------------------------
// Helper functions
// ---------------------------------------------------------------------------

export function getStepsByTier(tier: OnboardingTier): OnboardingStep[] {
  return ONBOARDING_STEPS.filter((step) => step.tier === tier);
}

export function getCriticalSteps(): OnboardingStep[] {
  return getStepsByTier("critical");
}

export function getRecommendedSteps(): OnboardingStep[] {
  return getStepsByTier("recommended");
}

export function getOptionalSteps(): OnboardingStep[] {
  return getStepsByTier("optional");
}

export function getTrackableSteps(): OnboardingStep[] {
  return ONBOARDING_STEPS.filter((step) => step.trackable);
}

/**
 * Get the tier display info for UI rendering
 */
export function getTierInfo(tier: OnboardingTier): { label: string; badgeClass: string; priority: number } {
  switch (tier) {
    case "critical":
      return { label: "Required", badgeClass: "badge-error", priority: 1 };
    case "recommended":
      return { label: "Recommended", badgeClass: "badge-warning", priority: 2 };
    case "optional":
      return { label: "Optional", badgeClass: "badge-ghost", priority: 3 };
  }
}
