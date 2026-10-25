// app/admin/settings/page.tsx
import { PageHeader } from "@playaos/ui";

import { requireOperationsAdmin } from "@/lib/playaos/admin-operations";
import { readAdminCamp } from "@/lib/playaos/admin-context";
import { OrgSettingsForm } from "./_components/OrgSettingsForm";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const ctx = await requireOperationsAdmin();
  const org = await readAdminCamp(ctx).catch(() => null);

  return (
    <div>
      <PageHeader title="Settings" className="mb-6" titleClassName="font-bold text-2xl text-court" />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Org profile */}
        <div className="card border border-court/15 bg-white">
          <div className="card-body">
            <h2 className="card-title text-base">Camp profile</h2>
            <p className="text-xs text-court/50">Edit your camp&apos;s name, tagline, and branding.</p>
            {!org || org.tagline === undefined || org.description === undefined ? (
              <p role="status" className="text-sm text-court/60">
                Camp branding information is unavailable. Settings are read-only until it can be loaded.
              </p>
            ) : (
              <OrgSettingsForm
                defaults={{
                  name: org?.name ?? "",
                  tagline: org.tagline ?? "",
                  description: org.description ?? "",
                  logoUrl: org?.logoUrl ?? "",
                }}
              />
            )}
          </div>
        </div>

        {/* Placeholder for future settings */}
        <div className="card border border-court/15 bg-white">
          <div className="card-body">
            <h2 className="card-title text-base">Dues &amp; payments</h2>
            <p className="text-sm text-court/40">
              Payment-provider availability is configured in PlayaOS. Adjustments and manual entries are available to
              admins via the PlayaOS dashboard.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
