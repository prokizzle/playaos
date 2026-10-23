import { PageHeader } from "@/components/page-header";
import { logError } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

import { AccountsTabs } from "./accounts-tabs";
import {
  deleteProfiles,
  detectDuplicates,
  dismissDuplicate,
  getNeedsAttention,
  getOrphans,
  mergeAccounts,
  promoteToActive,
} from "./actions";

export default async function AccountsPage() {
  const pagePromise =
    globalBackend() === "playaos" ? requirePlayaosAdmin().then((domains) => domains.accounts.page()) : null;
  const [dupResult, attResult, orphResult] = await Promise.allSettled([
    pagePromise ? pagePromise.then((page) => page.duplicates) : detectDuplicates(),
    pagePromise ? pagePromise.then((page) => page.needsAttention) : getNeedsAttention(),
    pagePromise ? pagePromise.then((page) => page.orphans) : getOrphans(),
  ]);

  const duplicates = dupResult.status === "fulfilled" ? dupResult.value : null;
  const needsAttention = attResult.status === "fulfilled" ? attResult.value : null;
  const orphans = orphResult.status === "fulfilled" ? orphResult.value : null;

  if (dupResult.status === "rejected") logError(dupResult.reason, { action: "AccountsPage.detectDuplicates" });
  if (attResult.status === "rejected") logError(attResult.reason, { action: "AccountsPage.getNeedsAttention" });
  if (orphResult.status === "rejected") logError(orphResult.reason, { action: "AccountsPage.getOrphans" });

  return (
    <div className="space-y-6">
      <PageHeader title="Account Management" subtitle="Resolve duplicates, link accounts, and manage profile status" />

      <AccountsTabs
        duplicates={duplicates}
        needsAttention={needsAttention}
        orphans={orphans}
        actions={{
          dismissDuplicate,
          mergeAccounts,
          deleteProfiles,
          promoteToActive,
        }}
      />
    </div>
  );
}
