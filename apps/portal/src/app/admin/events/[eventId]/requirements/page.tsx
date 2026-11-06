import Link from "next/link";
import { notFound } from "next/navigation";

import { resolveEventContextSelection } from "@playa-os/portal-auth";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  getEventRequirementReadiness,
  listEventRequirementsForAdmin,
} from "@playa-os/portal-data/org/event-requirement-writes";
import { Badge, Card, PageHeader } from "@playaos/ui-kit";

import { formatEventDates, formatEventTimestamp } from "@/lib/event-format";

import { createEventRequirementAction, updateEventRequirementAction } from "./actions";
import { ReadinessTable } from "./readiness-table";
import { RequirementsEditor } from "./requirements-editor";

/**
 * One event's preparation checklist for organizers (playa-0i3qp.4): edit the items and see who
 * is ready. Only admins who may manage the event reach it; any other event id is a 404.
 */
export default async function EventRequirementsPage(props: { params: Promise<{ eventId: string }> }) {
  const auth = await requireAdminContext();
  const { eventId } = await props.params;
  const event = await resolveEventContextSelection(
    { orgId: auth.orgId, profileId: auth.profileId, role: auth.role },
    { eventId, source: "url" },
    "manage",
  );
  if (!event) notFound();

  const [requirements, readiness] = await Promise.all([
    listEventRequirementsForAdmin(auth.orgId, event.id),
    getEventRequirementReadiness(auth.orgId, event.id),
  ]);
  const archived = event.status === "archived";

  return (
    <section className="space-y-6">
      <Link
        className="link link-hover text-sm"
        href={`/admin/events?eventId=${encodeURIComponent(event.id)}`}
        prefetch={false}
      >
        ← Event workspace
      </Link>
      <PageHeader
        title="Preparation checklist"
        subtitle={`${event.name} · ${formatEventDates(event.startDate, event.endDate)}`}
        actions={archived ? <Badge tone="neutral">Archived · read-only</Badge> : undefined}
      />

      <Card
        title="Checklist items"
        subtitle="Volunteers acknowledge each item to show they are ready. This is a preparation checklist, not a legal waiver."
      >
        <RequirementsEditor
          readOnly={archived}
          requirements={requirements.map((requirement) => ({
            id: requirement.id,
            title: requirement.title,
            description: requirement.description,
            required: requirement.required,
            templateVersion: requirement.templateVersion,
            completionMode: requirement.completionMode,
          }))}
          actions={{
            create: createEventRequirementAction.bind(null, event.id),
            update: updateEventRequirementAction.bind(null, event.id),
          }}
        />
      </Card>

      <Card title="Readiness" subtitle="Required items for each registered volunteer.">
        <ReadinessTable readiness={readiness} formatTime={(value) => formatEventTimestamp(value, event.timezone)} />
      </Card>
    </section>
  );
}
