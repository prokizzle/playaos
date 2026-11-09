import { requireAdminContext } from "@playa-os/portal-auth/context";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { AccountsTabs } from "./accounts-tabs";
import { getAccountCounts } from "./actions";
import { detectDuplicates } from "./detect-duplicates";
import { getNeedsAttention } from "./get-needs-attention";
import { getOrphans } from "./get-orphans";
import { promoteToActive } from "./promote-to-active";
import { sendOrphanInvite } from "./send-orphan-invite";

export default async function AdminAccountsPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  // ADR-132: promote into the selected event, the year's single event, or the annual year; never the clock.
  // gate: requireAdminContext() above admitted the caller, delegates included.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  const promote =
    scope.kind === "event" || scope.kind === "annual" ? promoteToActive.bind(null, eventScopeToken(scope)) : null;

  const [countsResult, duplicateGroups, attentionProfiles, orphans] = await Promise.all([
    getAccountCounts(),
    detectDuplicates(),
    getNeedsAttention(),
    getOrphans(),
  ]);

  // Degrade on auth/load failure — do not throw into a 500 (PLA-1084 / ADR-077 Phase 4).
  const { duplicateCount, attentionCount, orphanCount } = countsResult.success
    ? countsResult.data
    : { duplicateCount: 0, attentionCount: 0, orphanCount: 0 };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Accounts</h1>
        <p className="text-base-content/60">Manage duplicate profiles, stuck accounts, and orphaned records</p>
      </div>

      {!countsResult.success && (
        <div className="alert alert-error">
          <span>Failed to load account counts: {countsResult.error}</span>
        </div>
      )}

      <AccountsTabs
        duplicateCount={duplicateCount}
        attentionCount={attentionCount}
        orphanCount={orphanCount}
        duplicateGroups={duplicateGroups}
        attentionProfiles={attentionProfiles}
        orphans={orphans}
        actions={{ sendOrphanInvite, promoteToActive: promote }}
      />
    </div>
  );
}
