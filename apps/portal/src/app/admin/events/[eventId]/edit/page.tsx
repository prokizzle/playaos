import { PageHeader } from "@playaos/ui-kit";

import { updateEventAction } from "../../actions";
import { EventForm, type EventFormStatus } from "../../event-form";
import { loadManagedEvent, toEventFormValues } from "../../manage-event";

export default async function EditEventPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const event = await loadManagedEvent(eventId);
  const status = event.status as EventFormStatus;

  return (
    <section className="space-y-6">
      <PageHeader
        subtitle={status === "archived" ? "This event is archived." : "Edit the event's details."}
        title={`Edit ${event.name}`}
      />
      <EventForm
        actions={{ save: updateEventAction.bind(null, event.id) }}
        cancelHref={`/admin/events/${event.id}`}
        defaultValues={toEventFormValues(event)}
        mode="edit"
        status={status}
      />
    </section>
  );
}
