import Link from "next/link";
import { redirect } from "next/navigation";

import { Clock } from "lucide-react";

import { getCronRemindersEnabled } from "@/lib/settings/cron-reminders";
import { createClient } from "@/lib/supabase/server";

import { updateCronRemindersEnabled } from "./actions";
import { CronRemindersToggle } from "./cron-reminders-toggle";

/**
 * Cron & Reminders settings — Super Admin only.
 * Toggle the daily reminder cron (payment, shift, document, onboarding emails) on or off.
 */
export default async function CronSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "super_admin") redirect("/admin/dashboard");

  const enabled = await getCronRemindersEnabled();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <h1 className="mt-2 font-bold text-2xl">Cron & Reminders</h1>
        <p className="mt-1 text-base-content/60 text-sm">
          Control whether the daily cron job sends reminder emails (payment, shift, document, onboarding).
        </p>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Clock className="h-5 w-5" />
            Reminder emails
          </h2>
          <p className="text-base-content/60 text-sm">
            When enabled, the scheduled job runs daily and sends payment (weekly), shift, document, and onboarding
            reminders. Turn off to pause all reminder emails without changing code or env.
          </p>
          <div className="mt-4">
            <CronRemindersToggle enabled={enabled} actions={{ updateEnabled: updateCronRemindersEnabled }} />
          </div>
        </div>
      </div>
    </div>
  );
}
