// TODO: Fetch org settings from API
// TODO: Implement settings form (name, slug, plan, branding, danger zone)
// TODO: Use API client for updates

import { Card, PageHeader } from "@playaos/ui-kit";

interface OrgSettingsProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgSettingsPage({ params }: OrgSettingsProps) {
  const { orgId } = await params;

  // TODO: const org = await api.orgs.get(orgId);
  // TODO: const settings = await api.orgs.getSettings(orgId);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Organization Settings" subtitle={`Org ID: ${orgId}`} className="mb-6" />

      <div className="space-y-6">
        {/* General settings */}
        <Card title="General" className="shadow-sm">
          {/* TODO: Name, slug, description form fields */}
          <p className="text-base-content/60">Organization name, subdomain, and description settings.</p>
        </Card>

        {/* Branding */}
        <Card title="Branding" className="shadow-sm">
          {/* TODO: Logo upload, theme, colors */}
          <p className="text-base-content/60">Logo, theme, and color customization.</p>
        </Card>

        {/* Danger zone */}
        <Card variant="danger" title="Danger Zone">
          {/* TODO: Delete org, transfer ownership */}
          <p className="text-base-content/60">Irreversible actions like deleting the organization.</p>
        </Card>
      </div>
    </div>
  );
}
