import { PageHeader } from "@playaos/ui-kit";

import { requirePlatformUser } from "@/lib/platform-auth";

import { loadSdkConfig } from "../actions";
import { SdkSetupPanel } from "../sdk-setup-panel";

export const dynamic = "force-dynamic";

interface SdkSetupProps {
  params: Promise<{ orgId: string }>;
}

export default async function SdkSetupPage({ params }: SdkSetupProps) {
  const { orgId } = await params;

  // Redirect unauthenticated visitors to login (throws/redirects when no session).
  await requirePlatformUser();

  // loadSdkConfig enforces owner/super_admin-of-org and returns null otherwise —
  // at this point that means "authenticated but not authorized".
  const config = await loadSdkConfig(orgId);

  if (!config) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="SDK setup" className="mb-4" />
        <p className="text-base-content/60">
          Organization not found, or you do not have permission to manage its developer settings.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="SDK setup" subtitle="Connect your app to PlayaOS with the SDK." className="mb-6" />

      <SdkSetupPanel config={config} />
    </div>
  );
}
