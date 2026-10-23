import Link from "next/link";

import { Settings, Users } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { GOOGLE_CONTACTS_SCOPES } from "@/lib/google/constants";
import { getGrantedScopes } from "@/lib/google/scopes";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import {
  deleteGoogleContact,
  getGoogleContactDetail,
  getUnsyncedCount,
  syncAllContacts,
  syncSingleContact,
} from "./actions";
import { ContactsTable } from "./contacts-table";

export const metadata: Metadata = {
  title: "Google Contacts | Admin",
  description: "Sync member profiles to Google Contacts",
};

export default async function ContactsPage() {
  redirectToPlayaosPortal("/admin/contacts");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const serviceClient = createServiceClient();
  const grantedScopes = await getGrantedScopes(serviceClient, user.id);
  const contactsConnected = GOOGLE_CONTACTS_SCOPES.every((s) => grantedScopes.includes(s));

  if (!contactsConnected) {
    return (
      <div className="space-y-6">
        <PageHeader title="Google Contacts" subtitle="Sync member profiles to Google Contacts" />
        <div className="alert alert-info">
          <span>Google Contacts is not connected. Connect it in your integration settings to start syncing.</span>
          <Link href="/admin/settings/integrations" className="btn btn-sm">
            <Settings className="size-4" />
            Connect
          </Link>
        </div>
      </div>
    );
  }

  const unsyncedResult = await getUnsyncedCount();
  const unsyncedCount = unsyncedResult.success ? unsyncedResult.data : 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Google Contacts" subtitle="Sync member profiles to Google Contacts" />

      {unsyncedCount > 0 && (
        <div className="alert alert-warning">
          <Users className="size-5" />
          <span>{unsyncedCount} member(s) haven&apos;t been synced to Google Contacts.</span>
        </div>
      )}

      <ContactsTable
        actions={{
          syncSingle: syncSingleContact,
          syncAll: syncAllContacts,
          deleteContact: deleteGoogleContact,
          getDetail: getGoogleContactDetail,
        }}
      />
    </div>
  );
}
