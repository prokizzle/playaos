import Link from "next/link";
import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import {
  DUES_PERKS_CONTENT_KEY,
  DUES_SECTIONS_CONTENT_KEY,
  type DuesPerk,
  resolveDuesSectionFlags,
} from "@playa-os/portal-data/contracts/dues-perks";

import { getOrgContent } from "@/lib/content/get-org-content";

import { saveDuesPerks, saveDuesSections } from "./actions";
import { PerksEditor } from "./perks-editor";
import { SectionsEditor } from "./sections-editor";

export default async function DuesPerksSettingsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireOrgContext();
  const row = await getOrgContent(orgId, DUES_PERKS_CONTENT_KEY);
  const initialPerks = (row?.valueRich as DuesPerk[] | null) ?? [];
  const sectionsRow = await getOrgContent(orgId, DUES_SECTIONS_CONTENT_KEY);
  const sectionFlags = resolveDuesSectionFlags(sectionsRow?.valueRich);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          &larr; Settings
        </Link>
        <h1 className="mt-2 font-bold text-3xl">Dues Page</h1>
        <p className="mt-2 text-base-content/60">
          Configure the perks members see and which sections appear on the &ldquo;Pay Camp Dues&rdquo; page.
        </p>
      </div>

      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">What Dues Cover</h2>
          <p className="mb-2 text-base-content/60 text-sm">
            These perks appear on the member &ldquo;Pay Camp Dues&rdquo; page. Leave empty to hide the section.
          </p>
          <PerksEditor initialPerks={initialPerks} saveAction={saveDuesPerks} />
        </div>
      </div>

      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">Visible Sections</h2>
          <p className="mb-2 text-base-content/60 text-sm">
            Show or hide individual sections of the &ldquo;Pay Camp Dues&rdquo; page.
          </p>
          <SectionsEditor initialFlags={sectionFlags} saveAction={saveDuesSections} />
        </div>
      </div>
    </div>
  );
}
