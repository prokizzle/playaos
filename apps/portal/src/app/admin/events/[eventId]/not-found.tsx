import Link from "next/link";

import { Card } from "@playaos/ui-kit";

export default function EventNotFound() {
  return (
    <Card title="Event not found">
      <div className="space-y-4">
        <p className="text-base-content/70">This event does not exist in your camp, or it was removed.</p>
        <Link className="btn btn-ghost" href="/admin/events" prefetch={false}>
          All events
        </Link>
      </div>
    </Card>
  );
}
