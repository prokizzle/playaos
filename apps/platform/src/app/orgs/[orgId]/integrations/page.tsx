import Link from "next/link";

import { db, oauthClients, orgGoogleConnections } from "@playa-os/db";
import { Badge, Button, Card, PageHeader } from "@playaos/ui-kit";
import { desc, eq } from "drizzle-orm";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { provisionPortalOAuthClientFormAction } from "./actions";
import {
  connectExistingCrowdedAction,
  getCrowdedStatusAction,
  submitCrowdedApplicationAction,
} from "./crowded-actions";
import {
  disconnectGivebutterAction,
  getGivebutterStatusAction,
  saveGivebutterAction,
  setGivebutterActiveAction,
} from "./givebutter-actions";
import { disconnectOrgGoogle, listOrgWritableCalendars, pickOrgCampCalendar } from "./google-calendar-actions";
import { GoogleCampCalendarPanel } from "./google-camp-calendar-panel";
import { CrowdedPanelSection, GivebutterPanelSection, WebhooksPanelSection } from "./panel-sections";
import {
  createWebhookAction,
  deleteWebhookAction,
  listDeliveriesAction,
  listWebhooksAction,
  rotateWebhookSecretAction,
  updateWebhookAction,
} from "./webhooks-actions";

export const dynamic = "force-dynamic";

interface OrgIntegrationsProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgIntegrationsPage({ params }: OrgIntegrationsProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();

  // Owner OR active super_admin of the org (canonical platform authz, matches the actions).
  const org = await requireOrgAccess(orgId, user.id);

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
  const givebutterStatus = await getGivebutterStatusAction(org.id);
  const webhooksResult = await listWebhooksAction(org.id);
  const crowdedResult = await getCrowdedStatusAction(org.id);
  const googleConnection = await db.query.orgGoogleConnections.findFirst({
    where: eq(orgGoogleConnections.orgId, org.id),
    columns: { calendarName: true },
  });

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

        <GoogleCampCalendarPanel
          orgId={org.id}
          connected={!!googleConnection}
          calendarName={googleConnection?.calendarName ?? null}
          actions={{ pickOrgCampCalendar, disconnectOrgGoogle, listOrgWritableCalendars }}
        />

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

        <Card title="Givebutter (donations & dues)" className="shadow-sm">
          {"error" in givebutterStatus ? (
            <div className="alert alert-error" role="alert">
              <p>You do not have access to this organization.</p>
            </div>
          ) : (
            <GivebutterPanelSection
              initial={givebutterStatus}
              actions={{
                save: saveGivebutterAction.bind(null, org.id),
                setActive: setGivebutterActiveAction.bind(null, org.id),
                disconnect: disconnectGivebutterAction.bind(null, org.id),
              }}
            />
          )}
        </Card>

        <Card title="Outbound webhooks" className="shadow-sm">
          <WebhooksPanelSection
            endpoints={webhooksResult.success ? webhooksResult.data : []}
            actions={{
              create: createWebhookAction.bind(null, org.id),
              update: updateWebhookAction.bind(null, org.id),
              rotate: rotateWebhookSecretAction.bind(null, org.id),
              remove: deleteWebhookAction.bind(null, org.id),
              listDeliveries: listDeliveriesAction.bind(null, org.id),
            }}
          />
        </Card>

        <Card title="Crowded (banking)" className="shadow-sm">
          <CrowdedPanelSection
            initial={
              crowdedResult.success
                ? crowdedResult.data
                : { crowdedOrgId: null, crowdedChapterId: null, financialProvider: null, crowdedStatus: null }
            }
            actions={{
              connectExisting: connectExistingCrowdedAction.bind(null, org.id),
              submitBankingApplication: submitCrowdedApplicationAction.bind(null, org.id),
            }}
          />
        </Card>
      </div>
    </div>
  );
}
