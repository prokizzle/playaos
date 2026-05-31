import { db } from "@playa-os/db/client";
import {
  addOns,
  commitments,
  feeTiers,
  givebutterWidgets,
  memberAddOns,
  memberCampYears,
  memberDuesStatus,
  profiles,
  scholarships,
  shelters,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import type { WidgetConfig } from "@playa-os/portal-data/contracts";
import { RV_SHELTER_TYPES } from "@playa-os/portal-data/contracts/shelters";
import type { TierEligibilityRule } from "@playa-os/portal-data/contracts/tier-eligibility-rule";
import {
  type EligibilityContext,
  enrichHumanReason,
  evaluateEligibility,
} from "@playa-os/portal-data/services/eligibility";
import { Card } from "@playaos/ui-kit";
import { and, eq, inArray } from "drizzle-orm";
import {
  BatteryCharging,
  CheckCircle,
  DoorOpen,
  Gift,
  Info,
  Music,
  Package,
  Refrigerator,
  ShowerHead,
  Umbrella,
  Utensils,
} from "lucide-react";

import { getMemberCommitmentValues, saveMemberCommitments } from "@/app/member/commitments/actions";
import type { CommitmentDef } from "@/components/commitments/commitments-form";
import { CopyPromoCodeButton } from "@/components/payments/copy-promo-code-button";
import { RichText } from "@/components/richtext-html";
import { getCampBranding, getCampFeatures } from "@/config/camp";
import { DUES_INFO, type DuesTier, formatCurrency, GIVEBUTTER_CHECKOUT_HELP } from "@/lib/content";
import { getDuesTiers } from "@/lib/dues-tiers";

import { PayDuesClient } from "./pay-dues-client";

const DUES_COVER_LABELS_WITH_MEALS = [
  "Full Power Grid",
  "Heated Showers",
  "Porta Potties",
  "Camp Meals",
  "Supplies",
  "Sound System",
  "Chilly Kitchen",
  "Shade Structures",
  "Camp Swag",
  "Storage & Transport",
];

const DUES_COVER_LABELS_WITHOUT_MEALS = [
  "Full Power Grid",
  "Heated Showers",
  "Porta Potties",
  "Sound System",
  "Shade Structures",
  "Camp Swag",
  "Storage & Transport",
];

function getDefaultDuesCoverLabels(): string[] {
  return getCampFeatures().offersMeals ? [...DUES_COVER_LABELS_WITH_MEALS] : [...DUES_COVER_LABELS_WITHOUT_MEALS];
}

interface PageProps {
  searchParams: Promise<Record<string, string>>;
}

export default async function PayDuesPage({ searchParams: _searchParams }: PageProps) {
  const { orgId, userId } = await requireOrgContext();

  const year = new Date().getFullYear();
  const duesTiers = await getDuesTiers(year, orgId);

  const [
    duesStatusRow,
    profileRow,
    rvShelterRow,
    scholarshipRow,
    widgetRowsList,
    campYearRow,
    commitmentDefRows,
    memberCommitmentValues,
    purchasedAddOnRows,
    tierRuleRows,
    addOnDefs,
  ] = await Promise.all([
    db
      .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
      .from(memberDuesStatus)
      .where(
        and(eq(memberDuesStatus.userId, userId), eq(memberDuesStatus.year, year), eq(memberDuesStatus.orgId, orgId)),
      )
      .limit(1)
      .then((rows) => rows[0]),

    db.query.profiles.findFirst({
      where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
      columns: { id: true, selectedDuesTier: true },
    }),

    db.query.shelters.findFirst({
      where: and(
        eq(shelters.ownerUserId, userId),
        inArray(shelters.shelterType, RV_SHELTER_TYPES),
        eq(shelters.year, year),
        eq(shelters.orgId, orgId),
      ),
      columns: { id: true },
    }),

    db.query.scholarships.findFirst({
      where: and(
        eq(scholarships.userId, userId),
        eq(scholarships.year, year),
        eq(scholarships.status, "assigned"),
        eq(scholarships.orgId, orgId),
      ),
      columns: { id: true, promoCode: true, discountAmount: true, status: true },
    }),

    db
      .select({
        id: givebutterWidgets.id,
        category: givebutterWidgets.category,
        tierKey: givebutterWidgets.tierKey,
        widgetId: givebutterWidgets.widgetId,
        label: givebutterWidgets.label,
        isActive: givebutterWidgets.isActive,
        year: givebutterWidgets.year,
      })
      .from(givebutterWidgets)
      .where(
        and(eq(givebutterWidgets.year, year), eq(givebutterWidgets.isActive, true), eq(givebutterWidgets.orgId, orgId)),
      ),

    db.query.memberCampYears.findFirst({
      where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
      columns: { transportMode: true },
    }),

    db
      .select({
        id: commitments.id,
        name: commitments.name,
        displayName: commitments.displayName,
        description: commitments.description,
        dataType: commitments.dataType,
        minValue: commitments.minValue,
        maxValue: commitments.maxValue,
      })
      .from(commitments)
      .where(and(eq(commitments.orgId, orgId), eq(commitments.year, year), eq(commitments.isActive, true))),

    getMemberCommitmentValues(orgId, userId, year),

    db
      .select({ id: memberAddOns.addOnId })
      .from(memberAddOns)
      .where(
        and(
          eq(memberAddOns.memberId, userId),
          eq(memberAddOns.orgId, orgId),
          eq(memberAddOns.year, year),
          eq(memberAddOns.status, "purchased"),
        ),
      ),

    // Parallel raw query for eligibility rules — getDuesTiers doesn't return them.
    db
      .select({
        id: feeTiers.id,
        name: feeTiers.name,
        eligibilityRules: feeTiers.eligibilityRules,
      })
      .from(feeTiers)
      .where(and(eq(feeTiers.year, year), eq(feeTiers.isActive, true), eq(feeTiers.orgId, orgId))),

    db
      .select({ id: addOns.id, displayName: addOns.displayName })
      .from(addOns)
      .where(and(eq(addOns.orgId, orgId), eq(addOns.year, year), eq(addOns.isActive, true))),
  ]);

  const hasPaidBaseDues = duesStatusRow?.hasPaidBaseDues === true;
  const transportMode = campYearRow?.transportMode ?? null;
  const hasRV = !!rvShelterRow;

  // Build (tier.name → rules) so we can look up rules using the same `id` that
  // getDuesTiers exposes (DuesTierInfo.id === feeTiers.name).
  const rulesByTierName = new Map<string, TierEligibilityRule[]>();
  for (const row of tierRuleRows) {
    rulesByTierName.set(row.name, (row.eligibilityRules as TierEligibilityRule[]) ?? []);
  }

  // Narrow `dataType` from the DB's `text` to the CommitmentDef union — the
  // CHECK constraint guarantees one of "integer" | "boolean", but TS sees `string`.
  const commitmentDefs: CommitmentDef[] = commitmentDefRows
    .filter(
      (r): r is typeof r & { dataType: "integer" | "boolean" } => r.dataType === "integer" || r.dataType === "boolean",
    )
    .map((r) => ({
      id: r.id,
      name: r.name,
      displayName: r.displayName,
      description: r.description,
      dataType: r.dataType,
      minValue: r.minValue,
      maxValue: r.maxValue,
    }));

  // Re-key member commitment values by commitment NAME so they match the
  // rule.field that the evaluator expects.
  const commitmentValuesByName: Record<string, number | boolean> = {};
  for (const def of commitmentDefs) {
    if (Object.hasOwn(memberCommitmentValues, def.id)) {
      commitmentValuesByName[def.name] = memberCommitmentValues[def.id];
    }
  }

  const purchasedAddOnIds = new Set(purchasedAddOnRows.map((r) => r.id));

  const profileForCtx = profileRow
    ? { id: profileRow.id, selectedDuesTier: profileRow.selectedDuesTier, transportMode }
    : { transportMode };

  const ctx: EligibilityContext = {
    profile: profileForCtx,
    commitments: commitmentValuesByName,
    addOns: purchasedAddOnIds,
  };

  const blockedTiers: Record<string, { reasons: string[] }> = {};
  for (const tier of duesTiers) {
    const rules = rulesByTierName.get(tier.id) ?? [];
    const { eligible, blockingRules } = evaluateEligibility(rules, ctx);
    if (!eligible) {
      blockedTiers[tier.id] = {
        reasons: blockingRules.map((b) =>
          enrichHumanReason(b.rule, { commitments: commitmentDefs, addOns: addOnDefs }),
        ),
      };
    }
  }
  // F3: If the member's stored selected tier is now blocked by eligibility,
  // drop the selection so the UI forces them to re-pick. Defense-in-depth —
  // saveDuesTier also re-evaluates eligibility on submit.
  const storedSelectedTier = (profileRow?.selectedDuesTier as string | null) ?? null;
  // Drop the stored selection when the tier is no longer in the active list
  // (e.g. admin deactivated it) — otherwise the deactivated id slips past the
  // blockedTiers check (which only enumerates active tiers) and the widget
  // renders with a stale selection that the picker can't represent.
  const storedTierIsActive = storedSelectedTier ? duesTiers.some((t) => t.id === storedSelectedTier) : false;
  const effectiveSelectedTier =
    storedSelectedTier && storedTierIsActive && !blockedTiers[storedSelectedTier] ? storedSelectedTier : null;

  const widgets = (widgetRowsList as unknown as WidgetConfig[]) ?? [];
  const selectedTier = effectiveSelectedTier ? (duesTiers.find((t) => t.id === effectiveSelectedTier) ?? null) : null;

  const minAmount = duesTiers.length ? Math.min(...duesTiers.map((t) => t.amount)) : null;
  const pageTitle = "Pay Camp Dues";
  const pageSubtitle = `Complete your payment to secure your spot at camp ${year}`;
  const scholarshipBannerTitle = "Scholarship Applied!";
  // biome-ignore lint/suspicious/noTemplateCurlyInString: {{amount}} is a display template placeholder, not JS
  const scholarshipBannerBodyHtml = "You have a ${{amount}} scholarship. Use the promo code below at checkout.";
  const duesCoverTitle = "What Your Dues Cover";
  const duesCoverIntroHtml = "Your contribution makes camp possible. Here's what we provide:";
  const duesCoverLabels = getDefaultDuesCoverLabels();
  const paidMessagePrefix = "Your camp dues are paid";
  const paidMessageSuffix = ". Thank you!";
  const nonprofitNoteHtml = DUES_INFO.nonprofitNote;
  const financialAssistanceTitle = "Need Financial Assistance?";
  const { budgetEmail: _budgetEmail, contactEmail: _contactEmail } = getCampBranding();
  const budgetEmail = _budgetEmail || _contactEmail;
  const financialAssistanceBodyHtml =
    minAmount != null
      ? `If ${formatCurrency(minAmount)} is out of reach for you this year, we have a limited number of scholarships available. Please don't hesitate to reach out to <a href="mailto:${budgetEmail}">${budgetEmail}</a>.`
      : `If camp dues are out of reach for you this year, we have a limited number of scholarships available. Please don't hesitate to reach out to <a href="mailto:${budgetEmail}">${budgetEmail}</a>.`;
  const rvTitle = "Have an RV?";
  const rvBodyHtml =
    'RV placement fees are now paid separately. <a href="/member/pay-rv-fees">Pay your RV placement fee &rarr;</a>';
  const partnerTitle = "Paying for Your Partner?";
  const partnerBodyHtml =
    "Select 2 tickets in the checkout form below. Givebutter will show contact info for both Ticket #1 and Ticket #2 \u2014 make sure your partner's email matches the one they use in the portal so their dues are marked as paid.";
  const checkoutHelpTitle = GIVEBUTTER_CHECKOUT_HELP.title;
  const defaultStepsHtml = `<ol>${GIVEBUTTER_CHECKOUT_HELP.steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;
  const checkoutHelpStepsHtml = defaultStepsHtml;
  const checkoutHelpScholarshipReminderHtml = GIVEBUTTER_CHECKOUT_HELP.scholarshipReminder;
  const chooseTierTitle = "Choose Your Tier";
  const chooseTierIntroHtml =
    "Dues are sliding scale \u2014 pay what you honestly can. If everyone does, it evens out to cover our costs.";
  const completePaymentTitle = "Complete Payment";

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="font-bold text-3xl">{pageTitle}</h1>
        <p className="text-base-content/60">{pageSubtitle}</p>
      </div>

      {scholarshipRow && (
        <div className="alert alert-success">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-6 w-6 shrink-0 stroke-current"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <div className="flex-1">
            <h3 className="font-bold">{scholarshipBannerTitle}</h3>
            <RichText
              html={scholarshipBannerBodyHtml.replace(
                /\{\{amount\}\}/g,
                Number(scholarshipRow.discountAmount).toFixed(0),
              )}
              className="text-sm"
            />
            <div className="mt-2 flex items-center gap-2">
              <code className="rounded bg-success-content/10 px-3 py-1 font-bold font-mono text-success-content">
                {scholarshipRow.promoCode}
              </code>
              <CopyPromoCodeButton code={scholarshipRow.promoCode} />
            </div>
          </div>
        </div>
      )}

      <Card title={duesCoverTitle}>
        <RichText html={duesCoverIntroHtml} className="text-base-content/60 text-sm" />
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            <BatteryCharging key="icon-0" className="h-5 w-5" />,
            <ShowerHead key="icon-1" className="h-5 w-5" />,
            <DoorOpen key="icon-2" className="h-5 w-5" />,
            <Utensils key="icon-3" className="h-5 w-5" />,
            <span key="icon-4" className="text-xl">
              🧇
            </span>,
            <Music key="icon-5" className="h-5 w-5" />,
            <Refrigerator key="icon-6" className="h-5 w-5" />,
            <Umbrella key="icon-7" className="h-5 w-5" />,
            <Gift key="icon-8" className="h-5 w-5" />,
            <Package key="icon-9" className="h-5 w-5" />,
          ].map((icon, i) => {
            const label = duesCoverLabels[i] ?? getDefaultDuesCoverLabels()[i] ?? "";
            return <DuesCoverItem key={label || `icon-${i}`} icon={icon} label={label} />;
          })}
        </div>
      </Card>

      {hasPaidBaseDues ? (
        <div className="alert alert-success">
          <CheckCircle className="h-5 w-5" />
          <span>
            {paidMessagePrefix}
            {selectedTier ? ` (${selectedTier.name} tier)` : ""}
            {paidMessageSuffix}
          </span>
        </div>
      ) : duesTiers.length === 0 ? (
        <Card title={chooseTierTitle}>
          <p className="text-base-content/70 text-sm">
            Your camp hasn't configured dues tiers yet — please check back later or contact your camp leadership.
          </p>
        </Card>
      ) : (
        <PayDuesClient
          initialTier={(effectiveSelectedTier as DuesTier | null) ?? null}
          widgets={widgets}
          tiers={duesTiers}
          blockedTiers={blockedTiers}
          commitments={commitmentDefs}
          commitmentValues={memberCommitmentValues}
          saveCommitmentsAction={saveMemberCommitments}
          nonprofitNoteHtml={nonprofitNoteHtml}
          chooseTierTitle={chooseTierTitle}
          chooseTierIntroHtml={chooseTierIntroHtml}
          completePaymentTitle={completePaymentTitle}
        />
      )}

      {!scholarshipRow && (
        <div className="rounded-lg border border-info/30 bg-info/10 p-4">
          <h3 className="font-semibold text-base-content">{financialAssistanceTitle}</h3>
          <RichText
            html={financialAssistanceBodyHtml}
            className="mt-1 text-base-content/80 text-sm [&_a]:text-info [&_a]:underline"
          />
        </div>
      )}

      {hasRV && (
        <Card title={rvTitle}>
          <RichText html={rvBodyHtml} className="mt-1 text-base-content/60 text-sm" />
        </Card>
      )}

      <Card title={partnerTitle}>
        <RichText html={partnerBodyHtml} className="mt-1 text-base-content/60 text-sm" />
      </Card>

      <div className="collapse-arrow collapse border border-info/30 bg-info/5">
        <input type="checkbox" />
        <div className="collapse-title flex items-center gap-2 font-medium">
          <Info className="h-4 w-4 text-info" />
          {checkoutHelpTitle}
        </div>
        <div className="collapse-content space-y-3 text-sm">
          {selectedTier && (
            <p>
              Your <span className="font-semibold">{selectedTier.name}</span> tier dues are{" "}
              <span className="font-semibold">{formatCurrency(selectedTier.amount)}</span> — that's all you need to pay.
            </p>
          )}
          <RichText html={checkoutHelpStepsHtml} className="[&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5" />
          {scholarshipRow && (
            <RichText html={checkoutHelpScholarshipReminderHtml} className="font-medium text-success" />
          )}
        </div>
      </div>
    </div>
  );
}

function DuesCoverItem({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg bg-base-200/50 p-3 text-center">
      <div className="text-primary">{icon}</div>
      <span className="text-xs">{label}</span>
    </div>
  );
}
