import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Button, Card, PageHeader } from "@playaos/ui-kit";

export default async function AdminEmailPage() {
  // V2: admin entry-gate (was unauthenticated — the index page had no
  // auth check at all; a non-admin could land on this URL).
  await requireAdminContext();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Email"
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/admin/email/settings">Settings</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin/email/templates">Templates</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin/email/delivery">Delivery</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin/email/analytics">Delivery Analytics</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin/email/history">View History</Link>
            </Button>
          </>
        }
      />

      <Card>
        <p className="text-base-content/80">
          Broadcasts, reminders, and bulk email are handled by a third-party service. This app sends only required
          transactional emails (e.g. application received, status updates, payment confirmations, booking confirmations)
          via Resend.
        </p>
        <p className="mt-2 text-base-content/60 text-sm">
          Use the links above to preview templates or view sent email history.
        </p>
      </Card>
    </div>
  );
}
