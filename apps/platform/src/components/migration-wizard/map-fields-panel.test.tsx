import { useEffect } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GetSourceSchemaAction, SourceTableSchema } from "@/lib/migration-types";

import { MapFieldsPanel } from "./map-fields-panel";
import { MigrationWizardProvider, useMigrationWizard } from "./wizard-context";

function src(name: string, cols: string[]): SourceTableSchema {
  return { name, columns: cols.map((c) => ({ name: c, type: "text", nullable: true })) };
}

// A realistic live (post-port) source whose same-name columns satisfy the default plan's required targets.
const VALID_SOURCES: SourceTableSchema[] = [
  src("profiles", ["id", "email", "name", "first_name", "last_name", "referral_code", "referred_by_user_id"]),
  src("member_camp_years", ["year", "user_id"]),
  src("applications", [
    "year",
    "user_id",
    "referred_by_user_id",
    "reviewed_by_user_id",
    "decision_made_by_user_id",
    "assigned_interviewer_id",
  ]),
  src("payments", ["amount", "user_id"]),
  src("dues_payments", ["payment_id", "description", "price", "total", "user_id", "paid_by_user_id"]),
  src("shelters", ["shelter_type", "year", "owner_user_id", "rv_dues_payer_user_id"]),
  src("shelter_assignments", ["shelter_id", "user_id"]),
  src("fee_tiers", ["name", "display_name", "amount", "year"]),
  src("fee_assignments", ["user_id", "year", "fee_tier_id", "assigned_by"]),
  src("givebutter_widgets", ["category", "widget_id"]),
  src("important_dates", ["title", "date", "year"]),
];

/** Seed a connection into the wizard, then render the panel (which reads `connection` from context). */
function Harness({ schemaAction }: { schemaAction: GetSourceSchemaAction }) {
  const { connection, setConnection } = useMigrationWizard();
  useEffect(() => {
    if (!connection) {
      setConnection({
        sessionHandle: "handle",
        tables: [{ name: "profiles", count: 1 }],
        totalTableCount: 1,
        truncated: false,
      });
    }
  }, [connection, setConnection]);
  return connection ? <MapFieldsPanel schemaAction={schemaAction} /> : null;
}

function renderPanel(schemaAction: GetSourceSchemaAction) {
  return render(
    <MigrationWizardProvider>
      <Harness schemaAction={schemaAction} />
    </MigrationWizardProvider>,
  );
}

describe("MapFieldsPanel", () => {
  it("reads the schema, seeds the default plan, and reports it ready when it validates clean", async () => {
    const schemaAction = vi.fn().mockResolvedValue({ ok: true, tables: VALID_SOURCES });
    renderPanel(schemaAction);

    expect(await screen.findByText(/ready to continue/i)).toBeInTheDocument();
    expect(schemaAction).toHaveBeenCalledWith("handle");
    // One row per mapped table, each labelled "source → target".
    expect(screen.getByText(/profiles → profiles/)).toBeInTheDocument();
  });

  it("surfaces blocking errors when a required target column has no source to satisfy it", async () => {
    // A source that matches none of the plan's source tables satisfies nothing, so required target
    // columns with no explicit mapping are reported — e.g. member_camp_years.year.
    const schemaAction = vi.fn().mockResolvedValue({ ok: true, tables: [src("legacy_members", ["id"])] });
    renderPanel(schemaAction);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/year/);
    expect(screen.queryByText(/ready to continue/i)).not.toBeInTheDocument();
  });

  it("shows an error when the schema read fails", async () => {
    const schemaAction = vi.fn().mockResolvedValue({ ok: false, error: "The session expired." });
    renderPanel(schemaAction);

    expect(await screen.findByRole("alert")).toHaveTextContent("The session expired.");
  });

  it("shows an error when the schema read throws", async () => {
    const schemaAction = vi.fn().mockRejectedValue(new Error("boom"));
    renderPanel(schemaAction);

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Could not read the source schema/));
  });

  it("retries the schema read when the operator clicks Try again", async () => {
    const schemaAction = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "Temporary glitch." })
      .mockResolvedValueOnce({ ok: true, tables: VALID_SOURCES });
    renderPanel(schemaAction);

    expect(await screen.findByRole("alert")).toHaveTextContent("Temporary glitch.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText(/ready to continue/i)).toBeInTheDocument();
    expect(schemaAction).toHaveBeenCalledTimes(2);
  });
});
