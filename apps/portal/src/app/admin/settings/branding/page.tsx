import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { eq } from "drizzle-orm";
import { ExternalLink } from "lucide-react";

export default async function BrandingSettingsPage() {
  const { orgId } = await requireOrgContext();
  const org = await dbAdmin.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { logoUrl: true, heroUrl: true, tagline: true, description: true },
  });

  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
  const platformUrl = `https://app.${baseDomain}/orgs/${orgId}/settings`;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          &larr; Settings
        </Link>
        <h1 className="mt-2 font-bold text-3xl">Camp Branding</h1>
        <p className="mt-2 text-base-content/60">Branding is configured in the PlayaOS Platform</p>
      </div>

      <div className="alert alert-info">
        <ExternalLink className="h-5 w-5 shrink-0" />
        <div>
          <p className="font-medium">Manage branding in Platform</p>
          <p className="text-sm">
            Logo, hero image, colors, and auth page customization are configured in the Platform under Organization
            Settings.{" "}
            <a href={platformUrl} target="_blank" rel="noopener noreferrer" className="underline">
              Open Platform Settings &rarr;
            </a>
          </p>
        </div>
      </div>

      <div className="card bg-base-100 shadow-sm">
        <div className="card-body space-y-4">
          <h2 className="font-semibold text-lg">Current Values</h2>

          <div>
            <p className="text-base-content/60 text-xs uppercase tracking-wide">Tagline</p>
            <p className="mt-1">{org?.tagline ?? <span className="text-base-content/40 italic">Not set</span>}</p>
          </div>

          <div>
            <p className="text-base-content/60 text-xs uppercase tracking-wide">Description</p>
            <p className="mt-1">{org?.description ?? <span className="text-base-content/40 italic">Not set</span>}</p>
          </div>

          <div>
            <p className="text-base-content/60 text-xs uppercase tracking-wide">Logo URL</p>
            {org?.logoUrl ? (
              <a
                href={org.logoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 block truncate text-primary text-sm hover:underline"
              >
                {org.logoUrl}
              </a>
            ) : (
              <p className="mt-1 text-base-content/40 text-sm italic">Not set</p>
            )}
          </div>

          <div>
            <p className="text-base-content/60 text-xs uppercase tracking-wide">Hero Image URL</p>
            {org?.heroUrl ? (
              <a
                href={org.heroUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 block truncate text-primary text-sm hover:underline"
              >
                {org.heroUrl}
              </a>
            ) : (
              <p className="mt-1 text-base-content/40 text-sm italic">Not set</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
