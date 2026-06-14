import { selectOnboardingItemsForPreset } from "./progress-selectors";
import type { OnboardingItem, OnboardingItemDef } from "./progress-types";

export const ONBOARDING_ITEMS: OnboardingItemDef[] = [
  {
    id: "invite_team",
    label: "Invite your leadership team",
    description: "Add at least one other admin to help manage camp",
    href: "/admin/members",
    excludePresets: [],
  },
  {
    id: "setup_fees",
    label: "Set up fee tiers & dues",
    description: "Configure pricing for your members",
    href: "/admin/settings/fees",
    excludePresets: ["operations"],
  },
  {
    id: "connect_givebutter",
    label: "Connect Givebutter",
    description: "Add your Givebutter widget IDs to collect payments",
    href: "/admin/settings/givebutter-widgets",
    excludePresets: ["operations"],
  },
  {
    id: "create_shifts",
    label: "Create shift types",
    description: "Define the kinds of shifts your camp needs",
    href: "/admin/shifts",
    excludePresets: ["membership", "lite"],
  },
  {
    id: "add_document",
    label: "Add a required document",
    description: "Set up waivers or agreements members must sign",
    href: "/admin/documents",
    excludePresets: ["operations", "lite"],
  },
  {
    id: "open_applications",
    label: "Open applications",
    description: "Start accepting new member applications",
    href: "/admin/applications",
    excludePresets: ["membership", "operations", "lite"],
  },
  {
    id: "connect_google",
    label: "Connect Google Calendar",
    description: "Link Google Calendar for vibe check scheduling",
    href: "/admin/settings/integrations",
    excludePresets: [],
  },
];

export function getOnboardingItems(preset: string): Omit<OnboardingItem, "completed">[] {
  return selectOnboardingItemsForPreset(ONBOARDING_ITEMS, preset);
}
