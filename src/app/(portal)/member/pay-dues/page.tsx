import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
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

import { CopyPromoCodeButton } from "@/components/payments/copy-promo-code-button";
import { RichText } from "@/components/richtext-html";
import { getCampBranding, getCampFeatures } from "@/config/camp";
import {
  DUES_INFO,
  type DuesTier,
  formatCurrency,
  GIVEBUTTER_CHECKOUT_HELP,
  getMinimumTierForTransport,
} from "@/lib/content";
import type { WidgetConfig } from "@/lib/contracts";
import { RV_SHELTER_TYPES } from "@/lib/contracts/shelters";
import { db } from "@/lib/drizzle";
import {
  givebutterWidgets,
  memberCampYears,
  memberDuesStatus,
  profiles,
  scholarships,
  shelters,
} from "@/lib/drizzle/schema/schema";
import { getDuesTiers } from "@/lib/dues-tiers";
import {
  contentToFlat,
  getPayDuesPageContent,
  getPayDuesStepStory,
  getPayDuesStory,
  PAY_DUES_STEP_COMPONENT_MAP,
  type PayDuesPageContent,
  parseLines,
} from "@/lib/sanity/pay-dues";
import { blokRichText } from "@/lib/sanity/richtext";

import { PayDuesClient } from "./pay-dues-client";
import { PayDuesTierState } from "./pay-dues-tier-state";
import { PayDuesWizard } from "./pay-dues-wizard";

const DUES_COVER_LABELS_WITH_MEALS = [
  "Full Power Grid",
  "Heated Showers",
  "Porta Potties",
  "Camp Meals",
  "Supplies",
  "Sound System",
  "Chilly Kitchen",
  "Shade Structures",
  "W&H Swag",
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
  searchParams: Promise<{ _sanity_c?: string; draft?: string }>;
}

export default async function PayDuesPage({ searchParams }: PageProps) {
  const params = await searchParams;
  // Trust only the middleware-validated header for auth decisions (prevents bypass via raw query param)
  const hdrs = await headers();
  const isSanityPreview = hdrs.get("x-sanity-preview") === "1" || params.draft === "true";
  const version = isSanityPreview ? ("draft" as const) : ("published" as const);

  const sanityComponent = typeof params._sanity_c === "string" ? params._sanity_c : null;
  const previewStep = sanityComponent ? PAY_DUES_STEP_COMPONENT_MAP[sanityComponent] : undefined;
  const isWizardPreview = isSanityPreview && previewStep !== undefined;

  // Get Clerk auth and CMS stories in parallel
  const [clerkAuth, story, step0Story, step1Story, step2Story] = await Promise.all([
    auth(),
    getPayDuesStory(version),
    getPayDuesStepStory(0, version),
    getPayDuesStepStory(1, version),
    getPayDuesStepStory(2, version),
  ]);

  // Look up internal profile from Clerk user ID
  let userId: string | null = null;
  if (clerkAuth.userId) {
    const profile = await db.query.profiles.findFirst({
      where: eq(profiles.clerkUserId, clerkAuth.userId),
      columns: { id: true },
    });
    userId = profile?.id ?? null;
  }

  if (!userId && !isSanityPreview) {
    redirect("/login");
  }

  const year = new Date().getFullYear();
  const duesTiers = await getDuesTiers(year);

  // In Sanity preview without auth, use placeholder data so editors can see the CMS layout
  let duesStatusRow: { hasPaidBaseDues: boolean | null } | undefined;
  let profileRow: { id: string; selectedDuesTier: string | null } | undefined;
  let rvShelterRow: { id: string } | undefined;
  let scholarshipRow: { id: string; promoCode: string; discountAmount: string; status: string } | undefined;
  let widgetRowsList: WidgetConfig[] | null = null;
  let campYearRow: { transportMode: string | null } | undefined;

  if (userId) {
    const [duesResult, profileResult, rvResult, scholarshipResult, widgetResult, campYearResult] = await Promise.all([
      db
        .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
        .from(memberDuesStatus)
        .where(eq(memberDuesStatus.userId, userId))
        .limit(1)
        .then((rows) => rows[0]),

      db.query.profiles.findFirst({
        where: eq(profiles.id, userId),
        columns: { id: true, selectedDuesTier: true },
      }),

      db.query.shelters.findFirst({
        where: and(
          eq(shelters.ownerUserId, userId),
          inArray(shelters.shelterType, RV_SHELTER_TYPES),
          eq(shelters.year, year),
        ),
        columns: { id: true },
      }),

      db.query.scholarships.findFirst({
        where: and(eq(scholarships.userId, userId), eq(scholarships.year, year), eq(scholarships.status, "assigned")),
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
        .where(and(eq(givebutterWidgets.year, year), eq(givebutterWidgets.isActive, true))),

      db.query.memberCampYears.findFirst({
        where: and(eq(memberCampYears.userId, userId), eq(memberCampYears.year, year)),
        columns: { transportMode: true },
      }),
    ]);

    duesStatusRow = duesResult;
    profileRow = profileResult;
    rvShelterRow = rvResult;
    scholarshipRow = scholarshipResult;
    widgetRowsList = (widgetResult as unknown as WidgetConfig[]) ?? null;
    campYearRow = campYearResult;
  }

  const hasPaidBaseDues = duesStatusRow?.hasPaidBaseDues === true;
  const transportMode = campYearRow?.transportMode ?? null;
  const minTier = getMinimumTierForTransport(transportMode);
  const hasRV = !!rvShelterRow;
  const PREVIEW_WIDGET_ID = "gG3o7g";
  const widgets: WidgetConfig[] =
    widgetRowsList ??
    (isSanityPreview
      ? [
          {
            id: "preview",
            category: "dues",
            tier_key: "default",
            widget_id: PREVIEW_WIDGET_ID,
            label: "Preview",
            is_active: true,
            year,
          },
        ]
      : []);
  const selectedTier = profileRow?.selectedDuesTier
    ? (duesTiers.find((t) => t.id === profileRow.selectedDuesTier) ?? null)
    : null;

  // Per-step stories (preferred) or single-story sections (legacy)
  const step0Sections = step0Story?.content?.sections;
  const step1Sections = step1Story?.content?.sections;
  const step2Sections = step2Story?.content?.sections;
  const hasStepStories = !!(step0Sections?.length || step1Sections?.length || step2Sections?.length);

  const legacySections = story?.content?.sections;
  const useBlocks = hasStepStories || (Array.isArray(legacySections) && legacySections.length > 0);

  if (useBlocks) {
    const appData = {
      userId: userId ?? "preview",
      hasPaidBaseDues,
      profile: profileRow ? { selected_dues_tier: profileRow.selectedDuesTier, transport_mode: transportMode } : null,
      selectedTier: selectedTier ?? null,
      tiers: duesTiers,
      scholarship: scholarshipRow
        ? { discount_amount: Number(scholarshipRow.discountAmount), promo_code: scholarshipRow.promoCode }
        : null,
      hasRV,
      widgets,
      minTier,
      minTierReason: minTier ? "Your transport mode (air travel) requires a minimum Supporter tier." : undefined,
    };

    const initialTier = (profileRow?.selectedDuesTier as DuesTier) ?? null;

    return (
      <PayDuesTierState userId={userId ?? "preview"} initialTier={initialTier}>
        <PayDuesWizard
          step0Sections={step0Sections ?? null}
          step1Sections={step1Sections ?? null}
          step2Sections={step2Sections ?? null}
          sections={hasStepStories ? undefined : (legacySections ?? undefined)}
          appData={appData}
          preview={isWizardPreview}
          previewStep={previewStep}
        />
      </PayDuesTierState>
    );
  }

  // Legacy: flat CMS content or no CMS
  const sb: PayDuesPageContent | null = story?.content
    ? contentToFlat(story.content as Record<string, unknown>)
    : await getPayDuesPageContent();

  const minAmount = DUES_INFO.minAmount;
  const sbRecord = (sb ?? {}) as Record<string, unknown>;
  const pageTitle = (sb?.title?.trim() || "Pay Camp Dues").trim();
  const pageSubtitle = (sb?.subtitle?.trim() || `Complete your payment to secure your spot at camp ${year}`).trim();
  const scholarshipBannerTitle = (sb?.scholarship_banner_title?.trim() || "Scholarship Applied!").trim();
  const scholarshipBannerBodyHtml = blokRichText(
    sbRecord,
    "scholarship_banner_body",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: {{amount}} is a Storyblok template variable, not JS
    "You have a ${{amount}} scholarship. Use the promo code below at checkout.",
  );
  const duesCoverTitle = (sb?.dues_cover_title?.trim() || "What Your Dues Cover").trim();
  const duesCoverIntroHtml = blokRichText(
    sbRecord,
    "dues_cover_intro",
    "Your contribution makes camp possible. Here's what we provide:",
  );
  const duesCoverLabels =
    parseLines(sb?.dues_cover_items).length > 0 ? parseLines(sb?.dues_cover_items) : getDefaultDuesCoverLabels();
  const paidMessagePrefix = (sb?.paid_message_prefix?.trim() || "Your camp dues are paid").trim();
  const paidMessageSuffix = (sb?.paid_message_suffix?.trim() || ". Thank you!").trim();
  const nonprofitNoteHtml = blokRichText(sbRecord, "nonprofit_note", DUES_INFO.nonprofitNote);
  const minTierReason = minTier
    ? (sb?.min_tier_reason?.trim() || "Your transport mode (air travel) requires a minimum Supporter tier.").trim()
    : undefined;
  const financialAssistanceTitle = (sb?.financial_assistance_title?.trim() || "Need Financial Assistance?").trim();
  const { budgetEmail: _budgetEmail, contactEmail: _contactEmail } = getCampBranding();
  const budgetEmail = _budgetEmail || _contactEmail;
  const financialAssistanceBodyHtml = blokRichText(
    sbRecord,
    "financial_assistance_body",
    `If ${formatCurrency(minAmount)} is out of reach for you this year, we have a limited number of scholarships available. Please don't hesitate to reach out to <a href="mailto:${budgetEmail}">${budgetEmail}</a>.`,
  );
  const rvTitle = (sb?.rv_title?.trim() || "Have an RV?").trim();
  const rvBodyHtml = blokRichText(
    sbRecord,
    "rv_body",
    'RV placement fees are now paid separately. <a href="/member/pay-rv-fees">Pay your RV placement fee &rarr;</a>',
  );
  const partnerTitle = (sb?.partner_title?.trim() || "Paying for Your Partner?").trim();
  const partnerBodyHtml = blokRichText(
    sbRecord,
    "partner_body",
    "Select 2 tickets in the checkout form below. Givebutter will show contact info for both Ticket #1 and Ticket #2 \u2014 make sure your partner's email matches the one they use in the portal so their dues are marked as paid.",
  );
  const checkoutHelpTitle = (sb?.checkout_help_title?.trim() || GIVEBUTTER_CHECKOUT_HELP.title).trim();
  const defaultStepsHtml = `<ol>${GIVEBUTTER_CHECKOUT_HELP.steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;
  const checkoutHelpStepsHtml = blokRichText(sbRecord, "checkout_help_steps", defaultStepsHtml);
  const checkoutHelpScholarshipReminderHtml = blokRichText(
    sbRecord,
    "checkout_help_scholarship_reminder",
    GIVEBUTTER_CHECKOUT_HELP.scholarshipReminder,
  );
  const chooseTierTitle = (sb?.choose_tier_title?.trim() || "Choose Your Tier").trim();
  const chooseTierIntroHtml = blokRichText(
    sbRecord,
    "choose_tier_intro",
    "Dues are sliding scale \u2014 pay what you honestly can. If everyone does, it evens out to cover our costs.",
  );
  const completePaymentTitle = (sb?.complete_payment_title?.trim() || "Complete Payment").trim();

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

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">{duesCoverTitle}</h2>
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
        </div>
      </div>

      {hasPaidBaseDues ? (
        <div className="alert alert-success">
          <CheckCircle className="h-5 w-5" />
          <span>
            {paidMessagePrefix}
            {selectedTier ? ` (${selectedTier.name} tier)` : ""}
            {paidMessageSuffix}
          </span>
        </div>
      ) : (
        <PayDuesClient
          userId={userId ?? "preview"}
          initialTier={(profileRow?.selectedDuesTier as DuesTier) ?? null}
          widgets={widgets}
          minTier={minTier}
          minTierReason={minTierReason}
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
        <div className="rounded-lg border border-base-300 bg-base-200/50 p-4">
          <h3 className="font-semibold">{rvTitle}</h3>
          <RichText html={rvBodyHtml} className="mt-1 text-base-content/60 text-sm" />
        </div>
      )}

      <div className="rounded-lg border border-base-300 bg-base-200/50 p-4">
        <h3 className="font-semibold">{partnerTitle}</h3>
        <RichText html={partnerBodyHtml} className="mt-1 text-base-content/60 text-sm" />
      </div>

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
