import { useEffect } from "react";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { MappingPlan, TableMapping } from "@/lib/migration-mapping-types";
import type { ValidationResult } from "@/lib/migration-mapping-validator";
import type { ConnectionInfo, SourceTableSchema } from "@/lib/migration-types";

import { InspectPanel } from "./inspect-panel";
import { MigrationWizardProvider, useMigrationWizard } from "./wizard-context";

function table(sourceTable: string, targetTable: string, enabled: boolean): TableMapping {
  return { sourceTable, targetTable, enabled, idStrategy: { kind: "auto" }, columns: [], fkRemaps: [] } as TableMapping;
}

const CONNECTION: ConnectionInfo = {
  sessionHandle: "handle",
  tables: [
    { name: "members", count: 10 },
    { name: "shelters", count: 5 },
    { name: "legacy_listings", count: 3 },
  ],
  totalTableCount: 3,
  truncated: false,
};
const PLAN: MappingPlan = {
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables: [table("members", "profiles", true), table("shelters", "shelters", false)],
};
const VALIDATION: ValidationResult = { errors: [], warnings: [{ table: "profiles", column: "x", message: "dropped" }] };
// Full discovered schema — `legacy_listings` has no mapping, so it must surface as unsupported.
const SOURCE_SCHEMAS: SourceTableSchema[] = [
  { name: "members", columns: [] },
  { name: "shelters", columns: [] },
  { name: "legacy_listings", columns: [] },
];

/** Seed connect + map-fields state into the wizard, then render the inspect panel. */
function Harness({ plan, sourceSchemas }: { plan: MappingPlan | null; sourceSchemas: SourceTableSchema[] }) {
  const { connection, mappingPlan, setConnection, setSourceSchemas, setMappingPlan, setValidation } =
    useMigrationWizard();
  useEffect(() => {
    if (!connection) {
      setConnection(CONNECTION);
      if (plan) {
        setSourceSchemas(sourceSchemas);
        setMappingPlan(plan);
        setValidation(VALIDATION);
      }
    }
  }, [connection, plan, sourceSchemas, setConnection, setSourceSchemas, setMappingPlan, setValidation]);
  // Render once both are present (or always, to exercise the "earlier steps" guard when plan is null).
  return connection && (mappingPlan || !plan) ? <InspectPanel /> : null;
}

function renderPanel(plan: MappingPlan | null, sourceSchemas = SOURCE_SCHEMAS) {
  return render(
    <MigrationWizardProvider>
      <Harness plan={plan} sourceSchemas={sourceSchemas} />
    </MigrationWizardProvider>,
  );
}

describe("InspectPanel", () => {
  it("renders the dry-run summary + per-table rows from wizard state", async () => {
    renderPanel(PLAN);

    const summary = await screen.findByTestId("dry-run-summary");
    // Singular copy + exact total (no `~`, all counts known).
    expect(summary).toHaveTextContent("1 table (10 rows) will import");
    expect(summary).toHaveTextContent("1 skipped");
    expect(summary).toHaveTextContent("1 not supported");
    expect(summary).toHaveTextContent("1 warning");

    expect(screen.getByText("members → profiles")).toBeInTheDocument();
    // Unmapped source table is flagged as unsupported.
    expect(screen.getByText("legacy_listings")).toBeInTheDocument();
    expect(screen.getByText("Not supported in PlayaOS")).toBeInTheDocument();
    // The disabled-table badge ("Disabled") is distinct from the "Skipped" count column header.
    expect(screen.getByText("Disabled")).toBeInTheDocument();
  });

  it("distinguishes unresolved suppression from an intentional table exclusion", async () => {
    renderPanel(PLAN, [...SOURCE_SCHEMAS, { name: "user_profiles", columns: [] }]);
    expect(await screen.findByRole("status")).toHaveTextContent("user_profiles (count unknown)");
    expect(screen.getByRole("status")).toHaveTextContent("both unsubscribe and bounce timestamps");
    expect(screen.getByRole("status")).not.toHaveTextContent("legacy_listings");
  });

  it("prompts to finish earlier steps when there is no plan yet", async () => {
    renderPanel(null);
    expect(await screen.findByText(/Complete the connect and map-fields steps first/)).toBeInTheDocument();
  });
});
