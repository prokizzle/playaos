import { Suspense } from "react";

import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { GOOGLE_CONTACTS_SCOPES } from "@playa-os/portal-data/google/constants";
import { hasAllScopes } from "@playa-os/portal-data/google/scopes";
import { Button, Card } from "@playaos/ui-kit";
import { ExternalLink, Users } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { CardSkeleton } from "@/components/skeletons";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { ContactsSyncPanel } from "./contacts-sync-panel";
export const metadata: Metadata = {
  title: "Contacts | Admin",
  description: "Sync member directory to Google Contacts",
};

export default async function AdminContactsPage() {
  const { userId, orgId, profileId, role } = await requireAdminContext();
  // ADR-132: sync the selected event's attendees, or the annual year's; never the server clock.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");

  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Users className="h-6 w-6 text-primary" />
          Contacts
        </h1>
        <p className="mt-1 text-base-content/60">Sync member directory to Google Contacts</p>
      </div>

      {scope.kind === "event" || scope.kind === "annual" ? (
        <Suspense key={eventScopeToken(scope)} fallback={<CardSkeleton />}>
          <ContactsContent userId={userId} scopeToken={eventScopeToken(scope)} keepsContacts={scope.kind === "event"} />
        </Suspense>
      ) : (
        <AdminScopeUnavailable scope={scope} action="/admin/contacts" feature="contact sync" />
      )}
    </div>
  );
}

/** `keepsContacts`: an event group's delete removes the group only (see `deleteContactGroup`). */
export async function ContactsContent({
  userId,
  scopeToken,
  keepsContacts,
}: {
  userId: string;
  scopeToken: string;
  keepsContacts: boolean;
}) {
  const connected = await hasAllScopes(userId, GOOGLE_CONTACTS_SCOPES);

  if (!connected) {
    return (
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
    );
  }

  return (
    <Card>
      <ContactsSyncPanel scopeToken={scopeToken} keepsContacts={keepsContacts} />
    </Card>
  );
}
