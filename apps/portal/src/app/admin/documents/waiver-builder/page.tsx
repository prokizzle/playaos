import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getWaiverVars } from "@playa-os/portal-data/waivers/vars";
import type { Metadata } from "next";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeature } from "@/lib/event-features";
import { getRequestEventContext } from "@/lib/request-event-context";
import { WAIVER_TEMPLATES } from "@/lib/waivers/templates";

import { publishWaiver } from "./actions";
import { WaiverChat } from "./waiver-chat";

export const metadata: Metadata = {
  title: "Waiver Builder | Admin",
  description: "Create and customize waivers with AI assistance",
};

export default async function WaiverBuilderPage() {
  const context = await requireAdminContext();
  await requireEventFeature("DocumentManagement", "admin");
  const { orgId } = context;
  // Preview with the same year publishWaiver stamps on the document, so it matches members' view.
  const selectedEvent = await getRequestEventContext(delegatedScopeActor(context, true), "manage");
  const eventYear = selectedEvent
    ? selectedEvent.startDate
      ? Number(selectedEvent.startDate.slice(0, 4))
      : new Date().getFullYear()
    : undefined;
  const waiverVars = await getWaiverVars(orgId, eventYear);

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
        actions={{ publishWaiver: publishWaiver.bind(null, selectedEvent?.id ?? null) }}
      />
    </div>
  );
}
