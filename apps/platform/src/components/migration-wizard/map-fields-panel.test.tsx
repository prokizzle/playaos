import { useEffect } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GetSourceSchemaAction, SourceTableSchema } from "@/lib/migration-types";

import { MapFieldsPanel } from "./map-fields-panel";
import { MigrationWizardProvider, useMigrationWizard } from "./wizard-context";

function src(name: string, cols: string[]): SourceTableSchema {
  return { name, columns: cols.map((c) => ({ name: c, type: "text", nullable: true })) };
}

// A realistic source whose same-name columns satisfy the default plan's required targets.
const VALID_SOURCES: SourceTableSchema[] = [
  src("members", [
    "email",
    "auth_user_id",
    "name",
    "emergency_contact",
    "referred_by_member_id",
    "fee_tier_id",
    "discount_code_id",
  ]),
  src("member_camp_years", ["year", "member_id"]),
  src("applications", [
    "year",
    "member_id",
    "referred_by_member_id",
    "reviewed_by_member_id",
    "decision_made_by_member_id",
  ]),
  src("payments", ["amount", "member_id"]),
  src("payment_line_items", ["payment_id", "description", "price", "total", "member_id", "paid_by_member_id"]),
  src("shelters", ["shelter_type", "year", "owner_member_id", "rv_dues_payer_member_id"]),
  src("shelter_assignments", ["shelter_id", "member_id"]),
];

/** Seed a connection into the wizard, then render the panel (which reads `connection` from context). */
function Harness({ schemaAction }: { schemaAction: GetSourceSchemaAction }) {
  const { connection, setConnection } = useMigrationWizard();
  useEffect(() => {
    if (!connection) {
      setConnection({
        sessionHandle: "handle",
        tables: [{ name: "members", count: 1 }],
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
    expect(screen.getByText(/members → profiles/)).toBeInTheDocument();
  });

  it("surfaces blocking errors when a required target column has no source to satisfy it", async () => {
    // members has no `email` column → profiles.email (required) can't be auto-copied.
    const schemaAction = vi.fn().mockResolvedValue({ ok: true, tables: [src("members", ["auth_user_id"])] });
    renderPanel(schemaAction);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/email/);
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
