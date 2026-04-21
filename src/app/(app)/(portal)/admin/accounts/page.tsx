import { requireAdminContext } from "@/lib/auth/clerk";

import { AccountsTabs } from "./accounts-tabs";
import { getAccountCounts } from "./actions";
import { detectDuplicates } from "./detect-duplicates";

export default async function AdminAccountsPage() {
  const { orgId } = await requireAdminContext();
  const [{ duplicateCount, attentionCount, orphanCount }, duplicateGroups] = await Promise.all([
    getAccountCounts(),
    detectDuplicates(orgId),
  ]);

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
      />
    </div>
  );
}
