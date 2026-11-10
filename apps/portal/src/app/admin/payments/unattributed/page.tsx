import Link from "next/link";
import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { listUnattributedPayments } from "@playa-os/portal-data/payments/unattributed-queue";
import { PageHeader } from "@playaos/ui-kit";

import { getFinanceOrgCaller } from "@/lib/finance-payments-scope";

import { dismissUnattributed, rerunUnattributed } from "./actions";
import { UnattributedQueue } from "./unattributed-queue";

/**
 * Payments that arrived but credited nothing (playa-0i3qp.11.69). Org-wide, not event-scoped: an
 * unattributed payment belongs to no event yet. Same finance gate as the payments page.
 */
export default async function UnattributedPaymentsPage() {
  const caller = await getFinanceOrgCaller();
  if (!caller) redirect("/admin");

  const rows = await listUnattributedPayments(dbAdmin, caller.orgId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Unattributed payments"
        subtitle="Money that was recorded but credited to no event, year or add-on. Fix the mapping, then re-run, or dismiss it."
        actions={
          <Link href="/admin/payments" className="link text-sm">
            Back to payments
          </Link>
        }
      />
      <UnattributedQueue rows={rows} actions={{ dismiss: dismissUnattributed, rerun: rerunUnattributed }} />
    </div>
  );
}
