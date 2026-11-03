import { dbAdmin } from "@playa-os/db/client";
import { commitments } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { definitionScope, effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import { duesScopeToken } from "@playa-os/portal-data/dues/submitted-scope";
import { Card } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { type CommitmentDef, CommitmentsForm } from "@/components/commitments/commitments-form";
import { getRequestEventContext } from "@/lib/request-event-context";

import { saveMemberCommitments } from "./actions";
import { getMemberCommitmentValues } from "./queries";

export default async function MemberCommitmentsPage() {
  const { orgId, userId, profileId, role } = await requireOrgContext();
  const selectedEvent = await getRequestEventContext({ orgId, profileId, role }, "read_member_event", {
    allowEvent: (event) => event.status === "published",
  });
  // TODO PLA-681 replace with getActiveCampYear(orgId)
  const year = new Date().getFullYear();

  const [defsRaw, values] = await Promise.all([
    dbAdmin
      .select({
        id: commitments.id,
        name: commitments.name,
        eventId: commitments.eventId,
        displayName: commitments.displayName,
        description: commitments.description,
        dataType: commitments.dataType,
        minValue: commitments.minValue,
        maxValue: commitments.maxValue,
      })
      .from(commitments)
      .where(
        and(
          eq(commitments.orgId, orgId),
          definitionScope(commitments, { eventId: selectedEvent?.id, year }),
          eq(commitments.isActive, true),
        ),
      )
      .orderBy(asc(commitments.displayName)),
    getMemberCommitmentValues(orgId, userId, year, selectedEvent?.id),
  ]);

  // `data_type` is stored as plain text in Postgres; narrow to the form's
  // literal union and drop anything unrecognized so a stray row can't crash
  // the page.
  const defs: CommitmentDef[] = effectiveDefinitionsByName(defsRaw)
    .filter(
      (d): d is typeof d & { dataType: "integer" | "boolean" } => d.dataType === "integer" || d.dataType === "boolean",
    )
    .map((d) => ({
      id: d.id,
      name: d.name,
      displayName: d.displayName,
      description: d.description,
      dataType: d.dataType,
      minValue: d.minValue,
      maxValue: d.maxValue,
    }));

  // Bind the scope this page rendered so a save can't follow a later event switch in another tab.
  const scope = duesScopeToken(selectedEvent?.id);
  const saveAction = saveMemberCommitments.bind(null, scope);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="font-bold text-3xl">Your camp commitments</h1>
        <p className="text-base-content/60">
          These help your camp plan capacity and may affect your dues tier eligibility.
        </p>
      </div>

      {defs.length === 0 ? (
        <Card title="Commitments">
          <p className="text-base-content/70 text-sm">Your camp hasn't configured commitments yet.</p>
        </Card>
      ) : (
        // Keyed by scope: switching events on the same route remounts the form, so unsaved
        // drafts from one event cannot be submitted through the next event's bound action.
        <CommitmentsForm key={scope} commitments={defs} initialValues={values} saveAction={saveAction} variant="card" />
      )}
    </div>
  );
}
