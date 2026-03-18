// TODO: Fetch org integrations/config from API (DynamoDB org-settings)
// TODO: Display per-camp integration toggles and API key inputs
// See migration design: per-camp configurability section

interface OrgIntegrationsProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgIntegrationsPage({ params }: OrgIntegrationsProps) {
  const { orgId } = await params;

  // TODO: const integrations = await api.orgs.getIntegrations(orgId);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-6 font-bold text-2xl">Integrations</h1>
      <p className="mb-4 text-base-content/60 text-sm">Org ID: {orgId}</p>

      <div className="space-y-4">
        {/* Email */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="card-title">Email (SES)</h2>
                <p className="text-base-content/60 text-sm">
                  Default: Platform SES. Override with camp Resend API key.
                </p>
              </div>
              {/* TODO: Toggle + API key input */}
              <span className="badge badge-success badge-sm">Active</span>
            </div>
          </div>
        </div>

        {/* Analytics */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="card-title">Analytics</h2>
                <p className="text-base-content/60 text-sm">Optional Segment write key for per-camp analytics.</p>
              </div>
              {/* TODO: Toggle + write key input */}
              <span className="badge badge-ghost badge-sm">Not configured</span>
            </div>
          </div>
        </div>

        {/* Push Notifications */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="card-title">Push Notifications (SNS)</h2>
                <p className="text-base-content/60 text-sm">Enable or disable push notifications for this camp.</p>
              </div>
              {/* TODO: Toggle */}
              <span className="badge badge-ghost badge-sm">Disabled</span>
            </div>
          </div>
        </div>

        {/* Feature Flags */}
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="card-title">Feature Flags</h2>
                <p className="text-base-content/60 text-sm">Per-camp feature flag overrides (stored in DynamoDB).</p>
              </div>
              {/* TODO: Flag list with toggles */}
              <span className="badge badge-ghost badge-sm">Defaults</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
