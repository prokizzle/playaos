import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { orgIntegrations } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { and, eq } from "drizzle-orm";

import { saveCampaignsIntegration, saveTransactionalProvider } from "./actions";
import { EmailSettingsForm } from "./email-settings-form";

export default async function EmailSettingsPage() {
  const { orgId } = await requireAdminContext();

  const [transactional, campaigns] = await Promise.all([
    dbAdmin.query.orgIntegrations.findFirst({
      where: and(
        eq(orgIntegrations.orgId, orgId),
        eq(orgIntegrations.category, "transactional"),
        eq(orgIntegrations.isActive, true),
      ),
      columns: { provider: true },
    }),
    dbAdmin.query.orgIntegrations.findFirst({
      where: and(
        eq(orgIntegrations.orgId, orgId),
        eq(orgIntegrations.category, "campaigns"),
        eq(orgIntegrations.isActive, true),
      ),
      columns: { id: true },
    }),
  ]);

  const KNOWN_PROVIDERS = ["resend", "smtp"] as const;
  type TransactionalProvider = "default" | (typeof KNOWN_PROVIDERS)[number];
  const rawProvider = transactional?.provider ?? "default";
  const currentProvider: TransactionalProvider = (KNOWN_PROVIDERS as readonly string[]).includes(rawProvider)
    ? (rawProvider as TransactionalProvider)
    : "default";

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/email" className="text-primary text-sm hover:underline">
          &larr; Email
        </Link>
        <h1 className="mt-2 font-bold text-3xl">Email Provider Settings</h1>
        <p className="mt-1 text-base-content/60">Configure how transactional and campaign emails are delivered.</p>
      </div>

      <EmailSettingsForm
        currentTransactionalProvider={currentProvider}
        campaignsEnabled={campaigns !== undefined}
        actions={{ saveTransactionalProvider, saveCampaignsIntegration }}
      />
    </div>
  );
}
