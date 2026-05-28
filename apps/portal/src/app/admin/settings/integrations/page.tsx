import Link from "next/link";
import { redirect } from "next/navigation";

import { db } from "@playa-os/db/client";
import { adminGoogleTokens } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { GOOGLE_CALENDAR_SCOPES } from "@playa-os/portal-data/google/constants";
import { Card } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { setupContactSync, triggerContactSync } from "@/app/admin/email/actions";

import {
  createAndSaveCampCalendar,
  getCampCalendarConfig,
  getWritableCalendars,
  saveCampCalendar,
} from "./camp-calendar-actions";
import { CampCalendarPanel } from "./camp-calendar-panel";
import { CreateClientForm } from "./create-client-form";
import {
  disconnectGivebutter,
  getGivebutterIntegration,
  saveGivebutterIntegration,
  setGivebutterActive,
} from "./givebutter-actions";
import { GivebutterPanel } from "./givebutter-panel";
import { GoogleServicesPanel } from "./google-services-panel";
import { createOAuthClient, listOAuthClients, revokeOAuthClient } from "./oauth-clients-actions";
import { OAuthClientsTable } from "./oauth-clients-table";
import { ResendContactSyncPanel } from "./resend-contact-sync-panel";

export const metadata: Metadata = {
  title: "Integrations | Admin Settings",
};

interface PageProps {
  searchParams: Promise<{ success?: string; error?: string }>;
}

export default async function IntegrationsSettingsPage({ searchParams }: PageProps) {
  const { success, error } = await searchParams;
  const { userId, orgId, role } = await requireOrgContext();

  // Check if user is an admin
  if (!["admin", "super_admin"].includes(role ?? "")) {
    redirect("/member/dashboard");
  }

  // Get granted scopes from google tokens
  const googleToken = await db.query.adminGoogleTokens.findFirst({
    where: and(eq(adminGoogleTokens.userId, userId), eq(adminGoogleTokens.orgId, orgId)),
    columns: { grantedScopes: true },
  });
  const grantedScopes = googleToken?.grantedScopes ?? [];
  const calendarConnected = GOOGLE_CALENDAR_SCOPES.every((s) => grantedScopes.includes(s));
  const campCalendarConfig = calendarConnected ? await getCampCalendarConfig() : null;

  // OAuth clients (PLA-573 T22) — confidential clients have a hashed secret;
  // the secret itself is only ever shown once at creation time via the modal in
  // CreateClientForm. Revoke is a soft-delete (stamps revokedAt).
  const oauthClientsResult = await listOAuthClients();
  const givebutterResult = await getGivebutterIntegration();

  return (
    <div className="space-y-8">
      {success === "connected" && (
        <div className="alert alert-success">
          <span>Google service connected successfully!</span>
        </div>
      )}

      {error && (
        <div className="alert alert-error">
          <p>
            {error === "unauthorized" && "You must be an admin to connect Google services."}
            {error === "auth_failed" && "Google authentication failed. Please try again."}
            {error === "exchange_failed" && "Failed to connect. Please try again."}
            {error === "server_error" && "An unexpected error occurred. Please try again."}
            {error === "missing_params" && "Invalid OAuth response. Please try again."}
            {!["unauthorized", "auth_failed", "exchange_failed", "server_error", "missing_params"].includes(error) &&
              `Error: ${error}`}
          </p>
        </div>
      )}

      <div>
        <h1 className="font-bold text-2xl text-base-content">Integrations</h1>
        <p className="mt-1 text-base-content/70">Manage Google services and Resend contact sync.</p>
      </div>

      <Card title="Google Services">
        <p className="mb-4 text-base-content/70 text-sm">
          Connect Google services to enable calendar scheduling, document management, and contact sync.
        </p>
        <GoogleServicesPanel grantedScopes={grantedScopes} />
      </Card>

      {calendarConnected && (
        <Card title="Camp Calendar">
          <p className="mb-4 text-base-content/70 text-sm">
            Configure the shared camp calendar. All calendar features (events, sync) will use this calendar.
          </p>
          <CampCalendarPanel
            actions={{ getCampCalendarConfig, saveCampCalendar, createAndSaveCampCalendar, getWritableCalendars }}
            isSuperAdmin={role === "super_admin"}
            initialConfig={campCalendarConfig}
          />
        </Card>
      )}

      <Card title="OAuth Clients (third-party camp sites)">
        <p className="mb-4 text-base-content/70 text-sm">
          Register client IDs for external sites (e.g. your camp's marketing site) that use the PlayaOS Login SDK to
          sign members in. Confidential clients also receive a server-side secret — shown once.
        </p>
        {oauthClientsResult.success ? (
          <div className="space-y-6">
            <OAuthClientsTable clients={oauthClientsResult.data} revokeAction={revokeOAuthClient} />
            <div className="border-base-300 border-t pt-4">
              <h3 className="mb-2 font-semibold text-base">Register a new client</h3>
              <CreateClientForm createAction={createOAuthClient} />
            </div>
          </div>
        ) : (
          <div className="alert alert-error" role="alert">
            <p>Failed to load OAuth clients: {oauthClientsResult.error}</p>
          </div>
        )}
      </Card>

      <Card title="Resend (email broadcasts)">
        <p className="mb-4 text-base-content/70 text-sm">
          One-time setup creates contact properties and segments in Resend. Sync pushes member data so you can send
          segment-based broadcasts (e.g. Unpaid Dues, Admins). Requires super_admin.
        </p>
        <ResendContactSyncPanel actions={{ setupContactSync, triggerContactSync }} />
      </Card>

      <Card title="Givebutter (donations & dues)">
        <p className="mb-4 text-base-content/70 text-sm">
          Connect your camp's Givebutter account to receive donations and dues payments directly, without Zapier.
        </p>
        {givebutterResult.success ? (
          <GivebutterPanel
            actions={{
              save: saveGivebutterIntegration,
              setActive: setGivebutterActive,
              disconnect: disconnectGivebutter,
            }}
            initial={givebutterResult.data}
          />
        ) : (
          <div className="alert alert-error" role="alert">
            <p>Failed to load Givebutter integration: {givebutterResult.error}</p>
          </div>
        )}
      </Card>

      <div className="border-base-300 border-t pt-6 space-x-6">
        <Link href="/admin/settings/scheduling" className="text-primary text-sm hover:underline">
          Interview scheduling settings &rarr;
        </Link>
        <Link href="/admin/settings/integrations/webhooks" className="text-primary text-sm hover:underline">
          Outbound webhooks &rarr;
        </Link>
      </div>
    </div>
  );
}
