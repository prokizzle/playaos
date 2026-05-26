import Link from "next/link";

import { db, oauthClients, organizations } from "@playa-os/db";
import { Badge, Button, Card, PageHeader } from "@playaos/ui-kit";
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
        <PageHeader title="Integrations" className="mb-4" />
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
      <PageHeader
        title="Integrations"
        subtitle={org.name}
        className="mb-6"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/orgs/${org.id}/settings`}>Settings</Link>
          </Button>
        }
      />

      <div className="space-y-4">
        <Card
          title="Camp portal OAuth"
          subtitle="Public Supabase OAuth client for member and admin portal sign-in."
          className="shadow-sm"
          actions={
            <div className="flex shrink-0 flex-col items-start gap-3 sm:items-end">
              <Badge tone={activePortalClient ? "success" : "ghost"} size="sm">
                {activePortalClient ? "Provisioned" : "Not configured"}
              </Badge>
              {!activePortalClient ? (
                <form action={provisionPortalOAuthClientFormAction.bind(null, org.id)}>
                  <Button type="submit" size="sm">
                    Provision client
                  </Button>
                </form>
              ) : null}
            </div>
          }
        >
          {activePortalClient ? (
            <p className="break-all font-mono text-base-content/70 text-xs">
              {activePortalClient.supabaseClientId ?? activePortalClient.clientId}
            </p>
          ) : null}
        </Card>

        <Card title="OAuth clients" className="shadow-sm">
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
                        <Badge tone={client.revokedAt ? "ghost" : "success"} size="sm">
                          {client.revokedAt ? "Revoked" : "Active"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-base-content/60 text-sm">No OAuth clients have been provisioned for this org.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
