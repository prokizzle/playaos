import Link from "next/link";
import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { listReminderSettings } from "@playa-os/portal-data/settings/reminder-settings";

import { updateReminderSetting } from "./actions";
import { ReminderTypeToggle } from "./reminder-type-toggle";

/**
 * Cron & Reminders settings — Super Admin only.
 * Per-type weekly reminder emails run on the ADR-089 member-reminders job (unarmed until scheduled).
 */
export default async function CronSettingsPage() {
  const { orgId, role } = await requireOrgContext();

  if (role !== "super_admin") redirect("/admin/dashboard");

  const settings = await listReminderSettings(orgId);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <h1 className="mt-2 font-bold text-2xl">Cron & Reminders</h1>
        <p className="mt-1 text-base-content/60 text-sm">
          Weekly reminder emails for this camp. Each type is off by default. When enabled, eligible members receive at
          most one email of that type per ISO week. The scheduled job ships unarmed until camp ops turns it on.
        </p>
      </div>

      <div className="card bg-base-100 shadow-sm">
        <div className="card-body gap-4">
          <h2 className="card-title text-lg">Reminder types</h2>
          {settings.map((row) => (
            <ReminderTypeToggle
              key={row.type}
              type={row.type}
              label={row.label}
              enabled={row.enabled}
              actions={{ updateEnabled: updateReminderSetting }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
