import Link from "next/link";
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { isSuperAdmin } from "@/lib/auth/abilities";
import { requirePlayaosMember } from "@/lib/playaos/request";

import { getContractSettings, updateContractSettings } from "./actions";
import { ContractSettingsForm } from "./contract-settings-form";

/**
 * Contract Letterhead settings — Super Admin only.
 * Configure camp name, legal entity, address, and footer shown on all contracts.
 */
export default async function ContractSettingsPage() {
  const { member } = await requirePlayaosMember();
  const superAdmin = isSuperAdmin(member.adminRoles, member.isDeveloper) || member.role === "super_admin";
  if (!superAdmin) redirect("/admin/dashboard");

  const result = await getContractSettings();
  if (!result.success || !result.data) redirect("/admin/settings");

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <div className="mt-2">
          <PageHeader
            title="Contract Letterhead"
            subtitle="Configure the branding shown on all contracts and waivers."
          />
        </div>
      </div>

      <ContractSettingsForm initialValues={result.data} actions={{ updateSettings: updateContractSettings }} />
    </div>
  );
}
