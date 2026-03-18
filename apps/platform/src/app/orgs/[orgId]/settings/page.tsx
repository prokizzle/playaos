// TODO: Fetch org settings from API
// TODO: Implement settings form (name, slug, plan, branding, danger zone)
// TODO: Use API client for updates

interface OrgSettingsProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgSettingsPage({ params }: OrgSettingsProps) {
  const { orgId } = await params;

  // TODO: const org = await api.orgs.get(orgId);
  // TODO: const settings = await api.orgs.getSettings(orgId);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-6 font-bold text-2xl">Organization Settings</h1>
      <p className="mb-4 text-base-content/60 text-sm">Org ID: {orgId}</p>

      <div className="space-y-6">
        {/* General settings */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">General</h2>
            {/* TODO: Name, slug, description form fields */}
            <p className="text-base-content/60">Organization name, subdomain, and description settings.</p>
          </div>
        </div>

        {/* Branding */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">Branding</h2>
            {/* TODO: Logo upload, theme, colors */}
            <p className="text-base-content/60">Logo, theme, and color customization.</p>
          </div>
        </div>

        {/* Danger zone */}
        <div className="card border border-error bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title text-error">Danger Zone</h2>
            {/* TODO: Delete org, transfer ownership */}
            <p className="text-base-content/60">Irreversible actions like deleting the organization.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
