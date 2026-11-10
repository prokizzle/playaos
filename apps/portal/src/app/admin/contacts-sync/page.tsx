import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { GOOGLE_CONTACTS_SCOPES } from "@playa-os/portal-data/google/constants";
import { hasAllScopes } from "@playa-os/portal-data/google/scopes";
import { Button, Card } from "@playaos/ui-kit";
import { ExternalLink, Users } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { getContactsSyncPreview } from "./actions";
import { SyncStatus } from "./sync-status";
export const metadata: Metadata = {
  title: "Contacts Sync | Admin",
  description: "Sync camp members to Google Contacts",
};

export default async function AdminContactsSyncPage() {
  // V2 entry-gate (admin only).
  const { userId, orgId, profileId, role } = await requireAdminContext();

  const connected = await hasAllScopes(userId, GOOGLE_CONTACTS_SCOPES);

  if (!connected) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-2xl">
            <Users className="h-6 w-6 text-primary" />
            Contacts Sync
          </h1>
          <p className="mt-1 text-base-content/60">Export camp members to Google Contacts</p>
        </div>

        <Card>
          <div className="py-8 text-center">
            <Users className="mx-auto mb-4 h-12 w-12 text-base-content/30" />
            <p className="text-base-content/60">Google Contacts is not connected.</p>
            <Button asChild variant="primary" size="sm" className="mt-4">
              <Link href="/admin/settings/integrations">
                <ExternalLink className="h-4 w-4" />
                Connect in Settings
              </Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // ADR-132: preview and sync the selected event's attendees, or the annual year's.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-8">
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Users className="h-6 w-6 text-primary" />
          Contacts Sync
        </h1>
        <AdminScopeUnavailable scope={scope} action="/admin/contacts-sync" feature="contact sync" />
      </div>
    );
  }
  const scopeToken = eventScopeToken(scope);

  const previewResult = await getContactsSyncPreview(scopeToken);
  const { preview, totalCount } = previewResult.success ? previewResult.data : { preview: [], totalCount: 0 };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Users className="h-6 w-6 text-primary" />
          Contacts Sync
        </h1>
        <p className="mt-1 text-base-content/60">
          Export camp members to Google Contacts. One-way sync: portal to Google.
        </p>
      </div>

      <Card key={scopeToken}>
        <SyncStatus preview={preview} totalCount={totalCount} scopeToken={scopeToken} />
      </Card>
    </div>
  );
}
