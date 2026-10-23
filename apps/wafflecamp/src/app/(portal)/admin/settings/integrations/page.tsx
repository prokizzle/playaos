import Link from "next/link";
import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { setupContactSync, triggerContactSync } from "@/app/(portal)/admin/email/actions";
import { PageHeader } from "@/components/page-header";
import { getAdminRolesFromProfile, isSuperAdmin } from "@/lib/auth/abilities";
import { requireAuth } from "@/lib/errors/helpers";
import { GOOGLE_CALENDAR_SCOPES } from "@/lib/google/constants";
import { getGrantedScopes } from "@/lib/google/scopes";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { createServiceClient } from "@/lib/supabase/server";

import {
  createAndSaveCampCalendar,
  getCampCalendarConfig,
  getWritableCalendars,
  saveCampCalendar,
} from "./camp-calendar-actions";
import { CampCalendarPanel } from "./camp-calendar-panel";
import { GoogleServicesPanel } from "./google-services-panel";
import { ResendContactSyncPanel } from "./resend-contact-sync-panel";

export const metadata: Metadata = {
  title: "Integrations | Admin Settings",
};

interface PageProps {
  searchParams: Promise<{ success?: string; error?: string }>;
}

export default async function IntegrationsSettingsPage({ searchParams }: PageProps) {
  redirectToPlayaosPortal("/admin/settings/integrations");
  const { success, error } = await searchParams;
  const user = await requireAuth();
  const supabase = createServiceClient();

  // Check if user is an admin
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, admin_roles, is_developer")
    .eq("id", user.id)
    .single();

  if (!profile || profile.role !== "admin") {
    redirect("/member/dashboard");
  }

  const grantedScopes = await getGrantedScopes(supabase, user.id);
  const isCalendarConnected = GOOGLE_CALENDAR_SCOPES.every((s) => grantedScopes.includes(s));
  const campCalendarConfig = isCalendarConnected ? await getCampCalendarConfig() : null;
  const superAdmin = isSuperAdmin(getAdminRolesFromProfile(profile), profile.is_developer === true);

  return (
    <div className="space-y-6">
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

      <PageHeader title="Integrations" subtitle="Manage Google services and Resend contact sync." />

      <section className="space-y-4">
        <div>
          <h2 className="font-semibold text-base-content text-lg">Google Services</h2>
          <p className="mt-1 text-base-content/70 text-sm">
            Connect Google services to enable calendar scheduling, document management, and contact sync.
          </p>
        </div>

        <GoogleServicesPanel grantedScopes={grantedScopes} />
      </section>

      {isCalendarConnected && (
        <section className="space-y-4">
          <div>
            <h2 className="font-semibold text-base-content text-lg">Camp Calendar</h2>
            <p className="mt-1 text-base-content/70 text-sm">
              Designate a shared Google Calendar for camp events. All admins will see this calendar on the Calendar
              page.
            </p>
          </div>
          <CampCalendarPanel
            currentConfig={campCalendarConfig}
            isSuperAdmin={superAdmin}
            actions={{ getWritableCalendars, saveCampCalendar, createAndSaveCampCalendar }}
          />
        </section>
      )}

      <section className="space-y-4">
        <div>
          <h2 className="font-semibold text-base-content text-lg">Resend (email broadcasts)</h2>
          <p className="mt-1 text-base-content/70 text-sm">
            One-time setup creates contact properties and segments in Resend. Sync pushes member data so you can send
            segment-based broadcasts (e.g. Unpaid Dues, Admins). Requires super admin access.
          </p>
        </div>

        <ResendContactSyncPanel actions={{ setupContactSync, triggerContactSync }} />
      </section>

      <div className="border-base-300 border-t pt-6">
        <Link href="/admin/settings/scheduling" className="text-primary text-sm hover:underline">
          Interview scheduling settings &rarr;
        </Link>
      </div>
    </div>
  );
}
