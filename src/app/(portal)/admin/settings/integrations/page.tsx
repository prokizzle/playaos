import Link from "next/link";
import { redirect } from "next/navigation";

import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { setupContactSync, triggerContactSync } from "@/app/(portal)/admin/email/actions";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { adminGoogleTokens } from "@/lib/drizzle/schema/schema";

import { GoogleServicesPanel } from "./google-services-panel";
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

      <section className="space-y-4">
        <div>
          <h2 className="font-semibold text-base-content text-lg">Google Services</h2>
          <p className="mt-1 text-base-content/70 text-sm">
            Connect Google services to enable calendar scheduling, document management, and contact sync.
          </p>
        </div>

        <GoogleServicesPanel grantedScopes={grantedScopes} />
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="font-semibold text-base-content text-lg">Resend (email broadcasts)</h2>
          <p className="mt-1 text-base-content/70 text-sm">
            One-time setup creates contact properties and segments in Resend. Sync pushes member data so you can send
            segment-based broadcasts (e.g. Unpaid Dues, Admins). Requires super_admin.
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
