import Link from "next/link";
import { redirect } from "next/navigation";

import { Bell } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { isSuperAdmin } from "@/lib/auth/abilities";
import { requirePlayaosMember } from "@/lib/playaos/request";
import type { ReminderType } from "@/lib/settings/reminder-settings";

import { updateReminderSetting } from "./actions";
import { ReminderToggleCard } from "./reminder-toggle-card";

const REMINDER_TYPES: { type: ReminderType; label: string; description: string }[] = [
  {
    type: "payment",
    label: "Payment Reminder",
    description: "Marked attending, haven't paid dues. Sends with the weekly Thursday cron.",
  },
  {
    type: "onboarding",
    label: "Onboarding Reminder",
    description: "Attending members with incomplete gates (readiness < 100%).",
  },
  {
    type: "documents",
    label: "Document Reminder",
    description: "Members who haven't signed required documents with approaching deadlines.",
  },
  {
    type: "logistics_undecided",
    label: "Logistics Undecided",
    description: "Attending members who haven't set transport, arrival, bike preference, etc.",
  },
  {
    type: "photo_avatar",
    label: "Photo (Avatar)",
    description: "Attending members who completed onboarding but haven't uploaded a profile photo.",
  },
  {
    type: "photo_fullsize",
    label: "Photo (Full-Size)",
    description: "Members with an avatar but no full-resolution photo for the printed camp directory.",
  },
  {
    type: "attendance_nudge",
    label: "Attendance Nudge",
    description: "Members marked as undecided on attendance this year.",
  },
];

export default async function CronSettingsPage() {
  const { domains, member } = await requirePlayaosMember();
  const superAdmin = isSuperAdmin(member.adminRoles, member.isDeveloper) || member.role === "super_admin";
  if (!superAdmin) redirect("/admin/dashboard");
  const enabledTypes = new Set(
    (await domains.campSettings.admin()).reminders.filter((row) => row.enabled).map((row) => row.type),
  );

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <div className="mt-2">
          <PageHeader
            title="Cron & Reminders"
            subtitle="Enable or disable individual reminder types. The cron runs Thursdays at 9 AM."
          />
        </div>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Bell className="h-5 w-5" />
            Reminder types
          </h2>
          <p className="text-base-content/60 text-sm">
            Each toggle controls whether emails and push notifications are sent for that reminder type. All active types
            fire together on Thursdays.
          </p>
          <div className="mt-4 space-y-2">
            {REMINDER_TYPES.map((rt) => (
              <ReminderToggleCard
                key={rt.type}
                type={rt.type}
                label={rt.label}
                description={rt.description}
                enabled={enabledTypes.has(rt.type)}
                actions={{ updateSetting: updateReminderSetting }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
