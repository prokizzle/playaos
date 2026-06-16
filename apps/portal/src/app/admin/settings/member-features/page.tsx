import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getMemberFeatureAccess } from "@playa-os/portal-data/settings/member-features-store";
import { SlidersHorizontal } from "lucide-react";

import { MemberFeatureToggles } from "./member-feature-toggles";

/**
 * Member features — admin/super_admin only.
 * Toggle which member-facing features appear in the member sidebar and are
 * reachable via their routes. Everything is enabled by default.
 */
export default async function MemberFeaturesSettingsPage() {
  const { orgId } = await requireAdminContext();
  const access = await getMemberFeatureAccess(orgId);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <h1 className="mt-2 font-bold text-2xl">Member features</h1>
        <p className="mt-1 text-base-content/60 text-sm">
          Control which features members can see and open. Turning a feature off hides it from the member sidebar and
          blocks its pages — members who open the link directly are sent back to their dashboard. Dashboard, profile,
          and settings are always available.
        </p>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <SlidersHorizontal className="h-5 w-5" />
            Available to members
          </h2>
          <MemberFeatureToggles access={access} />
        </div>
      </div>
    </div>
  );
}
