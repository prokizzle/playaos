import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { feeTiers } from "@playa-os/db/schema";
import type { EventAccessActor } from "@playa-os/portal-auth";
import { and, eq } from "drizzle-orm";
import { TriangleAlert } from "lucide-react";

import { getYearEventScope } from "@/lib/request-event-scope";

import { feeTierScope } from "../../settings/fees/fee-scope";

interface FeeTierReminderProps {
  actor: EventAccessActor;
  year: number;
}

/**
 * Says the year has no fee tiers, which closing the previous year never copies. A reminder only:
 * nothing waits for it. A year with no single usable event shows its own event notice instead.
 */
export async function FeeTierReminder({ actor, year }: FeeTierReminderProps) {
  const scope = await getYearEventScope(actor, "manage", year);
  if (scope.kind !== "event" && scope.kind !== "annual") return null;
  const tier = await dbAdmin.query.feeTiers.findFirst({
    columns: { id: true },
    where: and(eq(feeTiers.orgId, actor.orgId), feeTierScope(scope)),
  });
  if (tier) return null;
  const query = scope.kind === "event" ? `?eventId=${scope.event.id}` : "";
  return (
    <div role="status" className="alert alert-warning text-sm">
      <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        {year} has no fee tiers yet. They are not copied from the previous year, so add them before members pay.
      </span>
      <Link href={`/admin/settings/fees${query}`} className="link link-hover font-medium">
        Add fee tiers
      </Link>
    </div>
  );
}
