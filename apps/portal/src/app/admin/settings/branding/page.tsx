import Link from "next/link";

import { db } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { eq } from "drizzle-orm";

import { updateBranding } from "./actions";
import { BrandingForm } from "./branding-form";

export default async function BrandingSettingsPage() {
  const { orgId } = await requireOrgContext();
  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { logoUrl: true, heroUrl: true, tagline: true, description: true },
  });

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          &larr; Settings
        </Link>
        <h1 className="mt-2 font-bold text-3xl">Camp Branding</h1>
        <p className="mt-2 text-base-content/60">Customize your camp's landing page appearance</p>
      </div>
      <BrandingForm
        initialValues={{
          logoUrl: org?.logoUrl ?? null,
          heroUrl: org?.heroUrl ?? null,
          tagline: org?.tagline ?? null,
          description: org?.description ?? null,
        }}
        actions={{ updateBranding }}
      />
    </div>
  );
}
