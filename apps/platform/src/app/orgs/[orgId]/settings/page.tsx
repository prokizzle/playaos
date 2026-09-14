import { Card, PageHeader } from "@playaos/ui-kit";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  refreshCustomDomain,
  removeBrandingImage,
  saveCustomDomain,
  saveSignInOptions,
  updateBranding,
  updateGeneral,
  uploadBrandingImage,
} from "./actions";
import { BrandingForm } from "./branding-form";
import { CustomDomainForm } from "./custom-domain-form";
import { getCustomDomainState, getOrgSettings, getSignInOptions } from "./data";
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

  const [settings, signIn, domainState] = await Promise.all([
    getOrgSettings(orgId),
    getSignInOptions(orgId),
    getCustomDomainState(orgId),
  ]);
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
              contactEmail: settings.contactEmail,
              emailFromName: settings.emailFromName,
            }}
            actions={{ updateGeneral: updateGeneral.bind(null, orgId) }}
          />
        </Card>

        <Card title="Branding" className="shadow-sm">
          <BrandingForm
            initialValues={{
              authPrimaryColor: settings.authPrimaryColor,
              authLegalCopy: settings.authLegalCopy,
              authShowPoweredBy: settings.authShowPoweredBy,
            }}
            imageFields={{
              logo: {
                currentUrl: settings.logoUrl,
                uploadAction: uploadBrandingImage.bind(null, orgId, "logo"),
                removeAction: removeBrandingImage.bind(null, orgId, "logo"),
              },
              hero: {
                currentUrl: settings.heroUrl,
                uploadAction: uploadBrandingImage.bind(null, orgId, "hero"),
                removeAction: removeBrandingImage.bind(null, orgId, "hero"),
              },
              authLogo: {
                currentUrl: settings.authLogoUrl,
                uploadAction: uploadBrandingImage.bind(null, orgId, "authLogo"),
                removeAction: removeBrandingImage.bind(null, orgId, "authLogo"),
              },
            }}
            actions={{ updateBranding: updateBranding.bind(null, orgId) }}
          />
        </Card>

        <Card title="Plan" className="shadow-sm">
          <PlanCard plan={settings.plan} planExpiresAt={settings.planExpiresAt} />
        </Card>

        <Card title="Custom Domain" className="shadow-sm">
          <CustomDomainForm
            initialValues={{
              customDomain: domainState.customDomain,
              authCustomDomain: domainState.authCustomDomain,
              customDomainVerifiedAt: domainState.customDomainVerifiedAt,
              authCustomDomainVerifiedAt: domainState.authCustomDomainVerifiedAt,
              dns: domainState.dns,
              authDns: domainState.authDns,
              vercelConfigured: domainState.vercelConfigured,
            }}
            actions={{
              saveCustomDomain: saveCustomDomain.bind(null, orgId),
              refreshCustomDomain: refreshCustomDomain.bind(null, orgId),
            }}
          />
        </Card>

        <Card title="Sign-in" className="shadow-sm">
          <SignInToggles initialValues={signIn} actions={{ saveSignInOptions: saveSignInOptions.bind(null, orgId) }} />
        </Card>
      </div>
    </div>
  );
}
