import Link from "next/link";
import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import type { Metadata } from "next";

import { createApiKeyAction, loadDeveloperPageData, revokeApiKeyAction } from "./actions";
import { ApiKeysPanel } from "./api-keys-panel";

export const metadata: Metadata = {
  title: "Developer | Admin Settings",
};

export default async function DeveloperSettingsPage() {
  // Cheap role gate first — avoids any DB work for non-super-admins
  const { role } = await requireOrgContext();
  if (role !== "super_admin") {
    redirect("/admin/dashboard");
  }

  // All DB access lives behind a "use server" boundary. Importing query
  // helpers from @playa-os/db directly into a Server Component triggers
  // turbopack to bundle the `postgres` driver into the RSC graph, which
  // fails on Node-only builtins (fs, net, tls).
  const { keys, mcpUrl, availableScopes } = await loadDeveloperPageData();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <h1 className="mt-2 font-bold text-2xl">Developer</h1>
        <p className="mt-1 text-base-content/60 text-sm">
          API keys for the PlayaOS MCP server and REST API. Keys are shown once on creation — store them somewhere safe.
        </p>
      </div>

      <ApiKeysPanel
        keys={keys}
        mcpUrl={mcpUrl}
        availableScopes={availableScopes}
        actions={{
          createKey: createApiKeyAction,
          revokeKey: revokeApiKeyAction,
        }}
      />
    </div>
  );
}
