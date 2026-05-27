import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { GOOGLE_CONTACTS_SCOPES } from "@playa-os/portal-data/google/constants";
import { hasAllScopes } from "@playa-os/portal-data/google/scopes";
import { Button, Card } from "@playaos/ui-kit";
import { ExternalLink, Users } from "lucide-react";
import type { Metadata } from "next";

import { getContactsSyncPreview } from "./actions";
import { SyncStatus } from "./sync-status";
export const metadata: Metadata = {
  title: "Contacts Sync | Admin",
  description: "Sync camp members to Google Contacts",
};

export default async function AdminContactsSyncPage() {
  // V2 entry-gate (admin only).
  const { userId } = await requireAdminContext();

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

  const previewResult = await getContactsSyncPreview();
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

      <Card>
        <SyncStatus preview={preview} totalCount={totalCount} />
      </Card>
    </div>
  );
}
