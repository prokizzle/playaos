import { AccountsTabs } from "./accounts-tabs";
import { getAccountCounts } from "./actions";
import { detectDuplicates } from "./detect-duplicates";
import { getNeedsAttention } from "./get-needs-attention";
import { getOrphans } from "./get-orphans";
import { sendOrphanInvite } from "./send-orphan-invite";

export default async function AdminAccountsPage() {
  const [countsResult, duplicateGroups, attentionProfiles, orphans] = await Promise.all([
    getAccountCounts(),
    detectDuplicates(),
    getNeedsAttention(),
    getOrphans(),
  ]);

  if (!countsResult.success) throw new Error(countsResult.error);
  const { duplicateCount, attentionCount, orphanCount } = countsResult.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Accounts</h1>
        <p className="text-base-content/60">Manage duplicate profiles, stuck accounts, and orphaned records</p>
      </div>

      <AccountsTabs
        duplicateCount={duplicateCount}
        attentionCount={attentionCount}
        orphanCount={orphanCount}
        duplicateGroups={duplicateGroups}
        attentionProfiles={attentionProfiles}
        orphans={orphans}
        actions={{ sendOrphanInvite }}
      />
    </div>
  );
}
