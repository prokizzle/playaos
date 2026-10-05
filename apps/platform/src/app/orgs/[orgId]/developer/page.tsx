import Link from "next/link";

import { Button, PageHeader } from "@playaos/ui-kit";

import { requirePlatformUser } from "@/lib/platform-auth";

import {
  createApiKeyAction,
  loadDeveloperPageData,
  loadSdkConfig,
  revokeApiKeyAction,
  updateAllowedEmbedOriginsAction,
} from "./actions";
import { ApiKeysPanel } from "./api-keys-panel";
import { EmbedOriginsPanel } from "./embed-origins-panel";

export const dynamic = "force-dynamic";

interface OrgDeveloperProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgDeveloperPage({ params }: OrgDeveloperProps) {
  const { orgId } = await params;

  // Redirect unauthenticated visitors to login (throws/redirects when no session).
  await requirePlatformUser();

  // loadDeveloperPageData enforces owner/super_admin-of-org and returns null
  // otherwise — at this point that means "authenticated but not authorized".
  const data = await loadDeveloperPageData(orgId);

  if (!data) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Developer" className="mb-4" />
        <p className="text-base-content/60">
          Organization not found, or you do not have permission to manage its API keys.
        </p>
        {/* requirePlatformUser above redirects unauthenticated visitors to login; reaching
            here means the caller is signed in but not an owner/super_admin of this org. */}
      </div>
    );
  }

  const sdkConfig = await loadSdkConfig(orgId);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Developer"
        subtitle="API keys for the PlayaOS MCP server and REST API. Keys are shown once on creation — store them somewhere safe."
        className="mb-6"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/orgs/${orgId}/developer/setup`}>SDK setup</Link>
          </Button>
        }
      />

      <ApiKeysPanel
        orgId={orgId}
        oauthClientsHref={`/orgs/${orgId}/integrations`}
        keys={data.keys}
        sdkConfig={sdkConfig}
        mcpUrl={data.mcpUrl}
        availableScopes={data.availableScopes}
        actions={{ createKey: createApiKeyAction, revokeKey: revokeApiKeyAction }}
      />

      <div className="mt-6">
        <EmbedOriginsPanel
          orgId={orgId}
          embedKeys={data.embedKeys}
          actions={{ updateOrigins: updateAllowedEmbedOriginsAction }}
        />
      </div>
    </div>
  );
}
