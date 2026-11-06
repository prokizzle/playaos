import { PageHeader } from "@playaos/ui-kit";

import { createEventAction } from "../actions";
import { EventForm } from "../event-form";
import { EMPTY_EVENT_FORM } from "../event-form-input";
import { requireEventManager } from "../manage-event";

export default async function NewEventPage() {
  await requireEventManager();

  return (
    <section className="space-y-6">
      <PageHeader
        subtitle="New events start as drafts. Only admins see a draft until you publish it."
        title="New event"
      />
      <EventForm
        actions={{ save: createEventAction }}
        cancelHref="/admin/events"
        defaultValues={EMPTY_EVENT_FORM}
        mode="create"
        status="draft"
      />
    </section>
  );
}
