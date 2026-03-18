/**
 * Camp settings — org configuration and preferences.
 *
 * TODO: Implement via API:
 * - Camp profile (name, slug, description, logo)
 * - Theme and branding configuration
 * - Feature toggles
 * - Integration settings (email provider, analytics, etc.)
 * - Camp year configuration
 * - Cron job and automation settings
 */
export default function SettingsPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Settings</h1>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Camp Profile</h2>
            <p className="text-base-content/60">Name, slug, description, and logo.</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Branding</h2>
            <p className="text-base-content/60">Theme, colors, and custom styling.</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Integrations</h2>
            <p className="text-base-content/60">Email, analytics, and payment providers.</p>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Features</h2>
            <p className="text-base-content/60">Enable or disable camp features.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
