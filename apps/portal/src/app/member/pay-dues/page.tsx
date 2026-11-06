import { requireOrgContext } from "@playa-os/portal-auth/context";
import { isDemoMode } from "@playa-os/portal-data/demo-mode";
import { duesScopeToken } from "@playa-os/portal-data/dues/submitted-scope";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";

import { saveMemberCommitments } from "@/app/member/commitments/actions";
import type { DuesTier } from "@/lib/content";
import { requireEventFeature } from "@/lib/event-features";
import { getRequestEventContext } from "@/lib/request-event-context";

import { saveDuesTier } from "./actions";
import { chooseTierIntroHtml, chooseTierTitle, completePaymentTitle, nonprofitNoteHtml, pageTitle } from "./copy";
import { loadPayDuesData } from "./data";
import { PayDuesClient } from "./pay-dues-client";
import { CheckoutHelp } from "./sections/checkout-help";
import { DuesCoverCard } from "./sections/dues-cover-card";
import { DuesNotConfigured } from "./sections/dues-not-configured";
import { FinancialAssistanceCard } from "./sections/financial-assistance-card";
import { PaidAlert } from "./sections/paid-alert";
import { PartnerNoteCard } from "./sections/partner-note-card";
import { RvNoteCard } from "./sections/rv-note-card";
import { ScholarshipBanner } from "./sections/scholarship-banner";

interface PageProps {
  searchParams: Promise<Record<string, string>>;
}

export default async function PayDuesPage({ searchParams: _searchParams }: PageProps) {
  const { orgId, userId, profileId, role } = await requireOrgContext();
  await requireEventFeature("DuesPayments", "member");
  const selectedEvent = await getRequestEventContext({ orgId, profileId, role }, "read_member_event", {
    allowEvent: (event) => event.status === "published",
  });

  const year = selectedEvent?.startDate ? Number(selectedEvent.startDate.slice(0, 4)) : await getActiveCampYear(orgId);
  const data = await loadPayDuesData({ orgId, userId, year, eventId: selectedEvent?.id });

  // Bind the scope this page rendered so saves can't follow a later event switch in another tab.
  const scope = duesScopeToken(selectedEvent?.id);

  const {
    duesPerks,
    sectionFlags,
    duesTiers,
    scholarshipRow,
    hasPaidBaseDues,
    hasRV,
    blockedTiers,
    effectiveSelectedTier,
    selectedTier,
    widgets,
    givebutterAccountId,
    minAmount,
    duesConfigured,
    commitmentDefs,
    memberCommitmentValues,
    assistanceEmail,
  } = data;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="font-bold text-3xl">{pageTitle}</h1>
        <p className="text-base-content/60">
          {selectedEvent
            ? `Complete your payment for ${selectedEvent.name}`
            : `Complete your payment to secure your spot at camp ${year}`}
        </p>
      </div>

      {scholarshipRow && (
        <ScholarshipBanner promoCode={scholarshipRow.promoCode} discountAmount={scholarshipRow.discountAmount} />
      )}

      {duesPerks.length > 0 && <DuesCoverCard perks={duesPerks} />}

      {hasPaidBaseDues ? (
        <PaidAlert selectedTierName={selectedTier?.name ?? null} />
      ) : !duesConfigured ? (
        <DuesNotConfigured />
      ) : (
        <PayDuesClient
          // Keyed by scope: an event switch on this route remounts the client form state.
          key={scope}
          initialTier={(effectiveSelectedTier as DuesTier | null) ?? null}
          widgets={isDemoMode() ? [] : widgets}
          givebutterAccountId={givebutterAccountId}
          tiers={duesTiers}
          blockedTiers={blockedTiers}
          commitments={commitmentDefs}
          commitmentValues={memberCommitmentValues}
          saveDuesTierAction={saveDuesTier.bind(null, scope)}
          saveCommitmentsAction={saveMemberCommitments.bind(null, scope)}
          nonprofitNoteHtml={nonprofitNoteHtml}
          chooseTierTitle={chooseTierTitle}
          chooseTierIntroHtml={chooseTierIntroHtml}
          completePaymentTitle={completePaymentTitle}
        />
      )}

      {!scholarshipRow && sectionFlags.financialAssistance && (
        <FinancialAssistanceCard minAmount={minAmount} assistanceEmail={assistanceEmail} />
      )}

      {hasRV && sectionFlags.rvNote && <RvNoteCard />}

      {sectionFlags.partnerNote && <PartnerNoteCard />}

      {sectionFlags.checkoutHelp && (
        <CheckoutHelp
          selectedTier={selectedTier ? { name: selectedTier.name, amount: selectedTier.amount } : null}
          hasScholarship={!!scholarshipRow}
        />
      )}
    </div>
  );
}
