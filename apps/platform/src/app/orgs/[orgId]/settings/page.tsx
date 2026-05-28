import { Card, PageHeader } from "@playaos/ui-kit";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { saveCustomDomain, saveSignInOptions, updateBranding, updateGeneral } from "./actions";
import { BrandingForm } from "./branding-form";
import { CustomDomainForm } from "./custom-domain-form";
import { getOrgSettings, getSignInOptions } from "./data";
import { GeneralForm } from "./general-form";
import { PlanCard } from "./plan-card";
import { SignInToggles } from "./sign-in-toggles";

export const dynamic = "force-dynamic";

interface OrgSettingsProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgSettingsPage({ params }: OrgSettingsProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();

  // Owner OR super_admin of the target org (canonical platform authz).
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Organization Settings" className="mb-6" />
        <p className="text-base-content/60">Organization not found.</p>
      </div>
    );
  }

  const [settings, signIn] = await Promise.all([getOrgSettings(orgId), getSignInOptions(orgId)]);
  if (!settings) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Organization Settings" className="mb-6" />
        <p className="text-base-content/60">Organization not found.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Organization Settings" subtitle={settings.name} className="mb-6" />

      <div className="space-y-6">
        <Card title="General" className="shadow-sm">
          <GeneralForm
            initialValues={{
              name: settings.name,
              slug: settings.slug,
              description: settings.description,
              tagline: settings.tagline,
            }}
            actions={{ updateGeneral: updateGeneral.bind(null, orgId) }}
          />
        </Card>

        <Card title="Branding" className="shadow-sm">
          <BrandingForm
            initialValues={{
              logoUrl: settings.logoUrl,
              heroUrl: settings.heroUrl,
              authLogoUrl: settings.authLogoUrl,
              authPrimaryColor: settings.authPrimaryColor,
              authLegalCopy: settings.authLegalCopy,
              authShowPoweredBy: settings.authShowPoweredBy,
            }}
            actions={{ updateBranding: updateBranding.bind(null, orgId) }}
          />
        </Card>

        <Card title="Plan" className="shadow-sm">
          <PlanCard plan={settings.plan} planExpiresAt={settings.planExpiresAt} />
        </Card>

        <Card title="Custom Domain" className="shadow-sm">
          <CustomDomainForm
            initialValues={{ customDomain: settings.customDomain, authCustomDomain: settings.authCustomDomain }}
            actions={{ saveCustomDomain: saveCustomDomain.bind(null, orgId) }}
          />
        </Card>

        <Card title="Sign-in" className="shadow-sm">
          <SignInToggles initialValues={signIn} actions={{ saveSignInOptions: saveSignInOptions.bind(null, orgId) }} />
        </Card>
      </div>
    </div>
  );
}
