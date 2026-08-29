import Link from "next/link";

import { listPublicApiKeys } from "@playa-os/db";
import { ArrowLeft } from "lucide-react";

import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

import { CreateKeyButton, RevokeKeyButton } from "./client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Developer — PlayaOS",
};

export default async function DeveloperPage() {
  const account = await requirePublicAccount();
  const keys = await listPublicApiKeys(account.id);

  return (
    <div className="space-y-8">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 text-base-content/60 text-sm hover:text-base-content"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to dashboard
      </Link>

      <div>
        <h1 className="font-semibold text-2xl text-base-content">Developer</h1>
        <p className="mt-1 text-base-content/60">Personal API keys and MCP connection for your CLI and agents.</p>
      </div>

      <section className="card bg-base-100 shadow-sm">
        <div className="card-body gap-4">
          <div className="flex items-center justify-between">
            <h2 className="card-title text-base">Personal API keys</h2>
            <CreateKeyButton />
          </div>

          <p className="text-base-content/50 text-xs">
            <code className="text-xs">pk_user_*</code> keys authenticate your CLI tools and AI agents as your PlayaOS
            account. Each key acts with your identity — keep them secret.
          </p>

          {keys.length === 0 ? (
            <p className="text-base-content/50 text-sm">No keys yet. Create one to connect the CLI or MCP.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Label</th>
                    <th>Prefix</th>
                    <th>Created</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {keys.map((key) => (
                    <tr key={key.id}>
                      <td>{key.label}</td>
                      <td className="font-mono text-base-content/60 text-xs">{key.keyPrefix}…</td>
                      <td className="text-base-content/60 text-xs">
                        {key.createdAt ? new Date(key.createdAt).toLocaleDateString() : "—"}
                      </td>
                      <td>
                        <RevokeKeyButton keyId={key.id} label={key.label} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="card bg-base-100 shadow-sm">
        <div className="card-body gap-4">
          <h2 className="card-title text-base">
            AI agent connection <span className="badge badge-ghost badge-sm align-middle">Beta</span>
          </h2>
          <p className="text-base-content/60 text-sm">
            Personal keys give AI agents access to the public MCP server (marketplace, packing, and other gift-layer
            tools, scoped to your account). ChatGPT and Claude can also connect via OAuth — see the{" "}
            <Link href="/ai" className="link">
              AI beta
            </Link>{" "}
            and{" "}
            <Link href="/agents" className="link">
              agent setup
            </Link>{" "}
            guides. For clients that take a key, the config looks like:
          </p>
          <div className="mockup-code">
            <pre className="px-4 py-3 text-xs">
              <code>{`{
  "mcpServers": {
    "playaos": {
      "url": "https://api.playaos.app/mcp",
      "headers": {
        "Authorization": "Bearer pk_user_YOUR_KEY_HERE"
      }
    }
  }
}`}</code>
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
