import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getWaiverVars } from "@playa-os/portal-data/waivers/vars";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { getRequestEventScope } from "@/lib/request-event-scope";
import { toResolvedReadScope } from "@/lib/resolved-read-scope";
import { WAIVER_TEMPLATES } from "@/lib/waivers/templates";

import { publishWaiver } from "./actions";
import { WaiverChat } from "./waiver-chat";

export const metadata: Metadata = {
  title: "Waiver Builder | Admin",
  description: "Create and customize waivers with AI assistance",
};

export default async function WaiverBuilderPage() {
  const context = await requireAdminContext();
  const { orgId } = context;
  // ADR-132 (playa-0i3qp.11.4.8): preview in the scope the page resolved, never the clock or the
  // active year. Several events this year ask the admin to choose; an unknown event is a 404.
  const scope = await getRequestEventScope(delegatedScopeActor(context, true), "manage");
  // Guard the event the page resolved, which can be the year's only event with no selection made.
  await requireEventFeatureInScope("DocumentManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Waiver Builder</h1>
        <AdminScopeUnavailable scope={scope} action="/admin/documents/waiver-builder" feature="the waiver builder" />
      </div>
    );
  }
  const waiverVars = await getWaiverVars(orgId, toResolvedReadScope(scope));
  // publishWaiver needs an event; on the annual path it refuses with "Select an event".
  const renderedEventId = scope.kind === "event" ? scope.event.id : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Waiver Builder</h1>
        <p className="mt-1 text-base-content/60">Create and customize waivers with AI assistance</p>
      </div>

      <WaiverChat
        templates={WAIVER_TEMPLATES.map((t) => ({
          slug: t.slug,
          name: t.name,
          description: t.description,
          category: t.category,
          content: t.content,
        }))}
        vars={waiverVars}
        actions={{ publishWaiver: publishWaiver.bind(null, renderedEventId) }}
      />
    </div>
  );
}
