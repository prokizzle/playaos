import { PageHeader } from "@playaos/ui-kit";

import { ImportRunsPanel } from "@/components/migration-wizard/import-runs-panel";
import { MigrationWizard } from "@/components/migration-wizard/migration-wizard";
import { RunActivityProvider } from "@/components/migration-wizard/run-activity";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { connectMigrationSource, getSourceSchema } from "./connect-action";
import { finalizeImportedYearAction, listImportedYears } from "./finalize-action";
import { recordOrgOriginAction } from "./origin-action";
import { clearStuckImport, listImportRuns } from "./runs-action";

export const dynamic = "force-dynamic";

interface MigrationPageProps {
  params: Promise<{ orgId: string }>;
}

export default async function MigrationPage({ params }: MigrationPageProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();
  // Owner OR active super_admin of the target org (canonical platform authz).
  const org = await requireOrgAccess(orgId, user.id);

  if (!org) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Migration" className="mb-4" />
        <p className="text-base-content/60">Organization not found.</p>
      </div>
    );
  }

  // Bind orgId server-side so the client can't substitute another org's id.
  return (
    <RunActivityProvider>
      <MigrationWizard
        orgName={org.name}
        connectAction={connectMigrationSource.bind(null, orgId)}
        schemaAction={getSourceSchema.bind(null, orgId)}
        executeUrl={`/api/orgs/${orgId}/migration/execute`}
        finalizeActions={{
          listYears: listImportedYears.bind(null, orgId),
          finalizeYear: finalizeImportedYearAction.bind(null, orgId),
        }}
        recordOrigin={recordOrgOriginAction.bind(null, orgId)}
      />
      <ImportRunsPanel
        actions={{ listRuns: listImportRuns.bind(null, orgId), clearRun: clearStuckImport.bind(null, orgId) }}
      />
    </RunActivityProvider>
  );
}
