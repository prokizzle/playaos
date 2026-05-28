import Link from "next/link";
import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { Button, Card } from "@playaos/ui-kit";
import type { Metadata } from "next";

import { CreateWebhookForm } from "./create-webhook-form";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  listWebhookDeliveries,
  listWebhookEndpoints,
  rotateWebhookSecret,
  updateWebhookEndpoint,
} from "./webhooks-actions";
import { WebhooksTable } from "./webhooks-table";

export const metadata: Metadata = {
  title: "Outbound Webhooks | Admin Settings",
};

export default async function WebhooksSettingsPage() {
  const { role } = await requireOrgContext();

  if (!["admin", "super_admin"].includes(role ?? "")) {
    redirect("/member/dashboard");
  }

  const endpointsResult = await listWebhookEndpoints();

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-2xl text-base-content">Outbound Webhooks</h1>
        <p className="mt-1 text-base-content/70">
          Deliver PlayaOS events (e.g. application status changes) to your own HTTPS endpoints. Each endpoint has a
          signing secret you use to verify deliveries.
        </p>
      </div>

      <Card title="Endpoints">
        <p className="mb-4 text-base-content/70 text-sm">
          Register HTTPS endpoints to receive event deliveries. The signing secret is shown once at creation; rotate it
          to issue a new one. Expand an endpoint to see its recent delivery attempts.
        </p>
        {endpointsResult.success ? (
          <div className="space-y-6">
            <WebhooksTable
              endpoints={endpointsResult.data}
              updateAction={updateWebhookEndpoint}
              rotateAction={rotateWebhookSecret}
              deleteAction={deleteWebhookEndpoint}
              listDeliveriesAction={listWebhookDeliveries}
            />
            <div className="border-base-300 border-t pt-4">
              <h3 className="mb-2 font-semibold text-base">Add an endpoint</h3>
              <CreateWebhookForm createAction={createWebhookEndpoint} />
            </div>
            <div className="border-base-300 border-t pt-4">
              {/* Deferred: "Send test event" depends on the Slice 2 delivery pipeline, which is not built yet. */}
              <span className="tooltip tooltip-right" data-tip="Available once the delivery pipeline (Slice 2) ships">
                <Button variant="ghost" size="sm" disabled>
                  Send test event
                </Button>
              </span>
            </div>
          </div>
        ) : (
          <div className="alert alert-error" role="alert">
            <p>Failed to load webhook endpoints: {endpointsResult.error}</p>
          </div>
        )}
      </Card>

      <div className="border-base-300 border-t pt-6">
        <Link href="/admin/settings/integrations" className="text-primary text-sm hover:underline">
          &larr; Back to integrations
        </Link>
      </div>
    </div>
  );
}
