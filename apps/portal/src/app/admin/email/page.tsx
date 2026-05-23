import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/clerk";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";

export default async function AdminEmailPage() {
  // V2: admin entry-gate (was unauthenticated — the index page had no
  // auth check at all; a non-admin could land on this URL).
  await requireAdminContext();

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Email</h1>
        <div className="flex gap-2">
          {/* Templates link omitted — /admin/email/templates is not yet
              extracted into apps/portal (see T28 deferred list). Restore
              once templates + email-system pkg lands. */}
          <Link href="/admin/email/history" className="btn btn-outline">
            View History
          </Link>
        </div>
      </div>

      <SectionCard>
        <p className="text-base-content/80">
          Broadcasts, reminders, and bulk email are handled by a third-party service. This app sends only required
          transactional emails (e.g. application received, status updates, payment confirmations, booking confirmations)
          via Resend.
        </p>
        <p className="mt-2 text-base-content/60 text-sm">
          Use the link above to view sent email history. Template preview is temporarily unavailable in the portal app
          while the email-template surface migrates.
        </p>
      </SectionCard>
    </div>
  );
}
