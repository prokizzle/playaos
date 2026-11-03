import "server-only";

import type { WidgetCategory, WidgetConfig } from "@playa-os/portal-data/contracts";
import {
  type DuesPerk,
  type DuesSectionFlags,
  resolveDuesSectionFlags,
} from "@playa-os/portal-data/contracts/dues-perks";
import { feeTierNameFromDuesTierKey } from "@playa-os/portal-data/contracts/givebutter-widget-keys";
import { effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import type { EligibilityContext } from "@playa-os/portal-data/services/eligibility";

import type { CommitmentDef } from "@/components/commitments/commitments-form";
import type { DuesTierInfo } from "@/lib/content";
import { getDuesTiers } from "@/lib/dues-tiers";

import { keyCommitmentValuesByName, narrowCommitmentDefs, resolveEffectiveSelectedTier } from "./derivations";
import { buildBlockedTiers } from "./eligibility";
import { loadPayDuesRows } from "./queries";

interface ScholarshipRow {
  id: string;
  promoCode: string;
  discountAmount: string;
  status: string;
}

/** Everything the pay-dues page needs to render, loaded + derived. */
export interface PayDuesData {
  duesPerks: DuesPerk[];
  sectionFlags: DuesSectionFlags;
  year: number;
  duesTiers: DuesTierInfo[];
  scholarshipRow: ScholarshipRow | undefined;
  hasPaidBaseDues: boolean;
  hasRV: boolean;
  blockedTiers: Record<string, { reasons: string[] }>;
  effectiveSelectedTier: string | null;
  selectedTier: DuesTierInfo | null;
  widgets: WidgetConfig[];
  givebutterAccountId: string | null;
  minAmount: number | null;
  duesConfigured: boolean;
  commitmentDefs: CommitmentDef[];
  memberCommitmentValues: Record<string, number | boolean>;
  assistanceEmail: string | null;
}

export async function loadPayDuesData({
  orgId,
  userId,
  year,
  eventId,
}: {
  orgId: string;
  userId: string;
  year: number;
  eventId?: string;
}): Promise<PayDuesData> {
  const duesTiers = await getDuesTiers(year, orgId, eventId);

  const {
    perksRow,
    sectionsRow,
    duesStatusRow,
    profileRow,
    eventDuesPreferenceRow,
    rvShelterRow,
    scholarshipRow,
    givebutterIntegrationRow,
    widgetRowsList,
    campYearRow,
    commitmentDefRows,
    memberCommitmentValues,
    purchasedAddOnRows,
    tierRuleRows,
    addOnDefs,
    orgRow,
  } = await loadPayDuesRows({ orgId, userId, year, eventId });

  const duesPerks = (perksRow?.valueRich as DuesPerk[] | null) ?? [];
  const sectionFlags = resolveDuesSectionFlags(sectionsRow?.valueRich);
  const assistanceEmail = orgRow?.contactEmail ?? null;

  const hasPaidBaseDues = duesStatusRow?.hasPaidBaseDues === true;
  const transportMode = campYearRow?.transportMode ?? null;
  const hasRV = !!rvShelterRow;

  // One effective definition per name (event-owned wins), the same rule saveDuesTier uses.
  const commitmentDefs = narrowCommitmentDefs(effectiveDefinitionsByName(commitmentDefRows));
  const commitmentValuesByName = keyCommitmentValuesByName(commitmentDefs, memberCommitmentValues);

  const purchasedAddOnIds = new Set(purchasedAddOnRows.map((r) => r.id));

  const profileForCtx = profileRow
    ? { id: profileRow.id, selectedDuesTier: profileRow.selectedDuesTier, transportMode }
    : { transportMode };

  const ctx: EligibilityContext = {
    profile: profileForCtx,
    commitments: commitmentValuesByName,
    addOns: purchasedAddOnIds,
  };

  const blockedTiers = buildBlockedTiers(duesTiers, tierRuleRows, ctx, {
    commitments: commitmentDefs,
    addOns: addOnDefs,
  });

  // The stored key is member-facing (`base`); tier ids are fee_tiers names (`base_dues`).
  const storedKey = (profileRow?.selectedDuesTier as string | null) ?? null;
  const storedSelectedTier = eventId
    ? (eventDuesPreferenceRow?.name ?? null)
    : storedKey
      ? feeTierNameFromDuesTierKey(storedKey)
      : null;
  const effectiveSelectedTier = resolveEffectiveSelectedTier(storedSelectedTier, duesTiers, blockedTiers);

  const widgets: WidgetConfig[] = (widgetRowsList ?? []).map((w) => ({
    ...w,
    category: w.category as WidgetCategory,
    year: w.year ?? year,
  }));
  const hasActiveDuesWidget = widgets.some((w) => w.category === "dues");
  const duesConfigured = duesTiers.length > 0 && hasActiveDuesWidget;
  const selectedTier = effectiveSelectedTier ? (duesTiers.find((t) => t.id === effectiveSelectedTier) ?? null) : null;

  const minAmount = duesTiers.length ? Math.min(...duesTiers.map((t) => t.amount)) : null;

  return {
    duesPerks,
    sectionFlags,
    year,
    duesTiers,
    scholarshipRow,
    hasPaidBaseDues,
    hasRV,
    blockedTiers,
    effectiveSelectedTier,
    selectedTier,
    widgets,
    givebutterAccountId: givebutterIntegrationRow?.widgetAccountId ?? null,
    minAmount,
    duesConfigured,
    commitmentDefs,
    memberCommitmentValues,
    assistanceEmail,
  };
}
