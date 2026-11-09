import { dbAdmin } from "@playa-os/db/client";
import { commitments } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { definitionScope, effectiveDefinitionsByName } from "@playa-os/portal-data/dues/definition-scope";
import { Card } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { type CommitmentDef, CommitmentsForm } from "@/components/commitments/commitments-form";
import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { saveMemberCommitments } from "./actions";
import { getMemberCommitmentValues } from "./queries";

export default async function MemberCommitmentsPage() {
  const { orgId, userId, profileId, role } = await requireOrgContext();
  // The same scope saveMemberCommitments re-resolves on submit, so the page and the save agree on
  // the year (ADR-132): a published event, or the configured camp year. Never the server clock.
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="mx-auto max-w-3xl space-y-8">
        <h1 className="font-bold text-3xl">Your camp commitments</h1>
        <MemberScopeUnavailable scope={scope} action="/member/commitments" />
      </div>
    );
  }
  const selectedEvent = scope.kind === "event" ? scope.event : undefined;
  const year = scope.year;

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
  // The token carries the rendered year, so a camp-year change mid-form is refused as stale.
  const scopeToken = eventScopeToken(scope);
  const saveAction = saveMemberCommitments.bind(null, scopeToken);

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
        <CommitmentsForm
          key={scopeToken}
          commitments={defs}
          initialValues={values}
          saveAction={saveAction}
          variant="card"
        />
      )}
    </div>
  );
}
