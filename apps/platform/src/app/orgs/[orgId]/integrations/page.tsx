import Link from "next/link";

import { db, oauthClients, organizations } from "@playa-os/db";
import { and, desc, eq } from "drizzle-orm";

import { requirePlatformUser } from "@/lib/platform-auth";

import { provisionPortalOAuthClientFormAction } from "./actions";

export const dynamic = "force-dynamic";

interface OrgIntegrationsProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgIntegrationsPage({ params }: OrgIntegrationsProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();

  const org = await db.query.organizations.findFirst({
    where: and(eq(organizations.id, orgId), eq(organizations.ownerSupabaseUserId, user.id)),
    columns: { id: true, name: true, slug: true },
  });

  if (!org) {
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="mb-4 font-bold text-2xl">Integrations</h1>
        <p className="text-base-content/60">Organization not found.</p>
      </div>
    );
  }

  const clients = await db.query.oauthClients.findMany({
    where: eq(oauthClients.orgId, org.id),
    orderBy: [desc(oauthClients.createdAt)],
  });
  const activePortalClient = clients.find((client) => client.name === "Camp portal" && !client.revokedAt);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-bold text-2xl">Integrations</h1>
          <p className="text-base-content/60 text-sm">{org.name}</p>
        </div>
        <Link href={`/orgs/${org.id}/settings`} className="btn btn-ghost btn-sm">
          Settings
        </Link>
      </div>

      <div className="space-y-4">
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="card-title">Camp portal OAuth</h2>
                <p className="text-base-content/60 text-sm">
                  Public Supabase OAuth client for member and admin portal sign-in.
                </p>
                {activePortalClient ? (
                  <p className="mt-3 break-all font-mono text-base-content/70 text-xs">
                    {activePortalClient.supabaseClientId ?? activePortalClient.clientId}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-col items-start gap-3 sm:items-end">
                <span className={`badge badge-sm ${activePortalClient ? "badge-success" : "badge-ghost"}`}>
                  {activePortalClient ? "Provisioned" : "Not configured"}
                </span>
                {!activePortalClient ? (
                  <form action={provisionPortalOAuthClientFormAction.bind(null, org.id)}>
                    <button type="submit" className="btn btn-primary btn-sm">
                      Provision client
                    </button>
                  </form>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">OAuth clients</h2>
            {clients.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="table-sm table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clients.map((client) => (
                      <tr key={client.id}>
                        <td>
                          <div className="font-medium">{client.name}</div>
                          <div className="break-all font-mono text-base-content/50 text-xs">
                            {client.supabaseClientId ?? client.clientId}
                          </div>
                        </td>
                        <td>{client.type}</td>
                        <td>
                          <span className={`badge badge-sm ${client.revokedAt ? "badge-ghost" : "badge-success"}`}>
                            {client.revokedAt ? "Revoked" : "Active"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-base-content/60 text-sm">No OAuth clients have been provisioned for this org.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
