import { db } from "@playa-os/db/client";
import { documents, feeTiers, givebutterWidgets, organizations, profiles, shiftTypes } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, sql } from "drizzle-orm";

export interface OnboardingItem {
  id: string;
  label: string;
  description: string;
  href: string;
  completed: boolean;
}

interface OnboardingItemDef {
  id: string;
  label: string;
  description: string;
  href: string;
  excludePresets: string[];
}

const ONBOARDING_ITEMS: OnboardingItemDef[] = [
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

/** Returns checklist item definitions filtered by preset. Does NOT check completion. */
export function getOnboardingItems(preset: string): Omit<OnboardingItem, "completed">[] {
  return ONBOARDING_ITEMS.filter((item) => !item.excludePresets.includes(preset)).map(
    ({ excludePresets: _, ...item }) => item,
  );
}

/** Returns full onboarding progress for an org, including completion status. */
export async function getOnboardingProgress(
  orgId: string,
): Promise<{ items: OnboardingItem[]; allComplete: boolean; dismissed: boolean }> {
  const year = new Date().getFullYear();

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { preset: true, onboardingDismissed: true },
  });

  if (!org) {
    logError(new Error(`Org not found for orgId: ${orgId}`), {
      action: "getOnboardingProgress",
      extra: { orgId },
    });
    return { items: [], allComplete: false, dismissed: true };
  }
  if (org.onboardingDismissed) return { items: [], allComplete: false, dismissed: true };

  const preset = org.preset ?? "other";
  const itemDefs = getOnboardingItems(preset);

  const [adminCount, feeCount, givebutterCount, shiftTypeCount, docCount] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), inArray(profiles.role, ["admin", "super_admin"])))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(feeTiers)
      .where(eq(feeTiers.orgId, orgId))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(givebutterWidgets)
      .where(and(eq(givebutterWidgets.orgId, orgId), eq(givebutterWidgets.year, year)))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(shiftTypes)
      .where(eq(shiftTypes.orgId, orgId))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(documents)
      .where(and(eq(documents.orgId, orgId), eq(documents.isActive, true)))
      .then((rows) => Number(rows[0]?.count ?? 0)),
  ]);

  const completionMap: Record<string, boolean> = {
    invite_team: adminCount >= 2,
    setup_fees: feeCount > 0,
    connect_givebutter: givebutterCount > 0,
    create_shifts: shiftTypeCount > 0,
    add_document: docCount > 0,
    open_applications: false,
    connect_google: false,
  };

  const items: OnboardingItem[] = itemDefs.map((def) => ({
    ...def,
    completed: completionMap[def.id] ?? false,
  }));

  const allComplete = items.every((item) => item.completed);

  return { items, allComplete, dismissed: false };
}
