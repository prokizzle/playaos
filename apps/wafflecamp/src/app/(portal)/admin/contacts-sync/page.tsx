import Link from "next/link";

import { ExternalLink, Users } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { GOOGLE_CONTACTS_SCOPES } from "@/lib/google/constants";
import { hasAllScopes } from "@/lib/google/scopes";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { getContactsSyncPreview } from "./actions";
import { SyncStatus } from "./sync-status";

export const metadata: Metadata = {
  title: "Contacts Sync | Admin",
  description: "Sync camp members to Google Contacts",
};

export default async function AdminContactsSyncPage() {
  redirectToPlayaosPortal("/admin/contacts-sync");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const serviceClient = createServiceClient();
  const connected = await hasAllScopes(serviceClient, user.id, GOOGLE_CONTACTS_SCOPES);

  if (!connected) {
    return (
      <div className="space-y-6">
        <PageHeader title="Contacts Sync" subtitle="Export camp members to Google Contacts" />

        <div className="rounded-lg border py-12 text-center">
          <Users className="mx-auto mb-4 h-12 w-12 text-base-content/30" />
          <p className="text-base-content/60">Google Contacts is not connected.</p>
          <Link href="/admin/settings/integrations" className="btn btn-primary btn-sm mt-4">
            <ExternalLink className="h-4 w-4" />
            Connect in Settings
          </Link>
        </div>
      </div>
    );
  }

  const previewResult = await getContactsSyncPreview();
  const { preview, totalCount } = previewResult.success ? previewResult.data : { preview: [], totalCount: 0 };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contacts Sync"
        subtitle="Export camp members to Google Contacts. One-way sync: portal to Google."
      />

      <SyncStatus preview={preview} totalCount={totalCount} />
    </div>
  );
}
