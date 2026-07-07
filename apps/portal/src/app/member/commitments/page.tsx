import { dbAdmin } from "@playa-os/db/client";
import { commitments } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { Card } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";

import { type CommitmentDef, CommitmentsForm } from "@/components/commitments/commitments-form";

import { getMemberCommitmentValues, saveMemberCommitments } from "./actions";

export default async function MemberCommitmentsPage() {
  const { orgId, userId } = await requireOrgContext();
  // TODO PLA-681 replace with getActiveCampYear(orgId)
  const year = new Date().getFullYear();

  const [defsRaw, values] = await Promise.all([
    dbAdmin
      .select({
        id: commitments.id,
        name: commitments.name,
        displayName: commitments.displayName,
        description: commitments.description,
        dataType: commitments.dataType,
        minValue: commitments.minValue,
        maxValue: commitments.maxValue,
      })
      .from(commitments)
      .where(and(eq(commitments.orgId, orgId), eq(commitments.year, year), eq(commitments.isActive, true)))
      .orderBy(asc(commitments.displayName)),
    getMemberCommitmentValues(orgId, userId, year),
  ]);

  // `data_type` is stored as plain text in Postgres; narrow to the form's
  // literal union and drop anything unrecognized so a stray row can't crash
  // the page.
  const defs: CommitmentDef[] = defsRaw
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
        <CommitmentsForm commitments={defs} initialValues={values} saveAction={saveMemberCommitments} variant="card" />
      )}
    </div>
  );
}
