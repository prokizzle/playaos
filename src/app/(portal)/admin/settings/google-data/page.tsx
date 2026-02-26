import Link from "next/link";

import { CheckCircle, ExternalLink, FileText, Settings, Shield, Users, XCircle } from "lucide-react";
import type { Metadata } from "next";

import { GOOGLE_CALENDAR_SCOPES, GOOGLE_CONTACTS_SCOPES, GOOGLE_DRIVE_SCOPES } from "@/lib/google/constants";
import { getGrantedScopes } from "@/lib/google/scopes";
import { getGoogleTokens } from "@/lib/google/tokens";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { GoogleDataActions } from "./google-data-actions";

export const metadata: Metadata = {
  title: "Google Data Management | Admin",
  description: "View and manage how your Google data is used",
};

interface ServiceInfo {
  id: string;
  name: string;
  icon: React.ReactNode;
  connected: boolean;
  scopes: string[];
  dataUsage: string;
  dataWritten: string;
}

export default async function GoogleDataPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const serviceClient = createServiceClient();
  const grantedScopes = await getGrantedScopes(serviceClient, user.id);
  const tokens = await getGoogleTokens(serviceClient, user.id);

  const calendarConnected = GOOGLE_CALENDAR_SCOPES.every((s) => grantedScopes.includes(s));
  const driveConnected = GOOGLE_DRIVE_SCOPES.some((s) => grantedScopes.includes(s));
  const contactsConnected = GOOGLE_CONTACTS_SCOPES.every((s) => grantedScopes.includes(s));

  const services: ServiceInfo[] = [
    {
      id: "calendar",
      name: "Google Calendar",
      icon: <FileText className="h-5 w-5" />,
      connected: calendarConnected,
      scopes: GOOGLE_CALENDAR_SCOPES.filter((s) => grantedScopes.includes(s)),
      dataUsage:
        "Reads calendar events to display in admin panel. Creates events for camp activities, member birthdays, and travel dates.",
      dataWritten:
        "Event titles (with member first names for birthdays/travel), event dates. No sensitive personal data is stored in event descriptions.",
    },
    {
      id: "drive",
      name: "Google Drive",
      icon: <FileText className="h-5 w-5" />,
      connected: driveConnected,
      scopes: GOOGLE_DRIVE_SCOPES.filter((s) => grantedScopes.includes(s)),
      dataUsage:
        "Read-only access to browse shared camp documents. Files are displayed in the admin panel but never downloaded or cached.",
      dataWritten: "No data is written to Google Drive. Access is strictly read-only.",
    },
    {
      id: "contacts",
      name: "Google Contacts",
      icon: <Users className="h-5 w-5" />,
      connected: contactsConnected,
      scopes: GOOGLE_CONTACTS_SCOPES.filter((s) => grantedScopes.includes(s)),
      dataUsage: "Syncs active member directory to a dedicated Google Contacts group for easy communication.",
      dataWritten:
        'Member first name, last name, email address, and phone number (if provided). Contacts are placed in a "Waffles & House Members" group.',
    },
  ];

  const connectedCount = services.filter((s) => s.connected).length;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-2xl">
            <Shield className="h-6 w-6 text-primary" />
            Google Data Management
          </h1>
          <p className="mt-1 text-base-content/60">View and manage how your Google account data is accessed and used</p>
        </div>
        <Link href="/admin/settings/integrations" className="btn btn-ghost btn-sm">
          <Settings className="h-4 w-4" />
          Manage Connections
        </Link>
      </div>

      {/* Overview */}
      <div className="stats border shadow">
        <div className="stat">
          <div className="stat-title">Connected Services</div>
          <div className="stat-value text-primary">{connectedCount}</div>
          <div className="stat-desc">of {services.length} available</div>
        </div>
        <div className="stat">
          <div className="stat-title">Token Status</div>
          <div className="stat-value text-lg">
            {tokens ? (
              <span className="flex items-center gap-1 text-success">
                <CheckCircle className="h-5 w-5" />
                Active
              </span>
            ) : (
              <span className="flex items-center gap-1 text-base-content/40">
                <XCircle className="h-5 w-5" />
                Not connected
              </span>
            )}
          </div>
          {tokens && <div className="stat-desc">Expires: {new Date(tokens.token_expires_at).toLocaleString()}</div>}
        </div>
      </div>

      {/* Service Cards */}
      <section className="space-y-4">
        <h2 className="font-semibold text-lg">Data Usage by Service</h2>

        <div className="grid gap-4 lg:grid-cols-3">
          {services.map((service) => (
            <div key={service.id} className="card border border-base-300 bg-base-100">
              <div className="card-body gap-3">
                <div className="flex items-start justify-between">
                  <h3 className="flex items-center gap-2 font-semibold">
                    {service.icon}
                    {service.name}
                  </h3>
                  {service.connected ? (
                    <span className="badge badge-success gap-1">
                      <CheckCircle className="h-3 w-3" />
                      Connected
                    </span>
                  ) : (
                    <span className="badge badge-ghost gap-1">
                      <XCircle className="h-3 w-3" />
                      Off
                    </span>
                  )}
                </div>

                <div className="space-y-2 text-sm">
                  <div>
                    <p className="font-medium text-base-content/80">How data is used:</p>
                    <p className="text-base-content/60">{service.dataUsage}</p>
                  </div>
                  <div>
                    <p className="font-medium text-base-content/80">What data is written:</p>
                    <p className="text-base-content/60">{service.dataWritten}</p>
                  </div>
                  {service.scopes.length > 0 && (
                    <div>
                      <p className="font-medium text-base-content/80">Scopes:</p>
                      <ul className="list-inside list-disc text-base-content/50 text-xs">
                        {service.scopes.map((scope) => (
                          <li key={scope}>{scope.split("/").pop()}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Data Deletion Actions */}
      <section className="space-y-4">
        <h2 className="font-semibold text-lg">Data Deletion &amp; Revocation</h2>
        <p className="text-base-content/60 text-sm">
          You can delete synced data or disconnect services at any time. Disconnecting removes our access but
          doesn&apos;t delete data already in your Google account — use the delete options below first.
        </p>

        <GoogleDataActions calendarConnected={calendarConnected} contactsConnected={contactsConnected} />
      </section>

      {/* Links */}
      <div className="flex flex-wrap gap-3 border-t pt-6">
        <Link href="/admin/calendar" className="btn btn-ghost btn-sm">
          Calendar
          <ExternalLink className="h-3 w-3" />
        </Link>
        <Link href="/admin/drive" className="btn btn-ghost btn-sm">
          Drive
          <ExternalLink className="h-3 w-3" />
        </Link>
        <Link href="/admin/contacts" className="btn btn-ghost btn-sm">
          Contacts
          <ExternalLink className="h-3 w-3" />
        </Link>
        <Link href="/admin/settings/integrations" className="btn btn-ghost btn-sm">
          Integration Settings
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>
    </div>
  );
}
