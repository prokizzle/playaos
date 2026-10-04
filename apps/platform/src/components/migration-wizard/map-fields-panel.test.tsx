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
  src("packing_list_categories", ["name"]),
  src("packing_list_items", ["category_id", "name"]),
  src("checklist_categories", ["name"]),
  src("checklist_items", ["category_id", "name"]),
  src("member_tags", ["name"]),
  src("member_tag_assignments", ["user_id", "tag_id", "assigned_by"]),
  src("documents", ["name", "document_type", "year"]),
  src("document_signatures", ["document_id", "user_id", "application_id"]),
  src("shift_types", ["name"]),
  src("shifts", ["shift_type_id", "shift_date", "year"]),
  src("shift_signups", ["shift_id", "user_id", "signed_up_by_user_id"]),
  src("interviewers", ["user_id"]),
  src("interviewer_availability", ["interviewer_id", "day_of_week", "start_time", "end_time"]),
  src("booking_links", ["slug"]),
  src("interview_bookings", [
    "booking_link_id",
    "application_id",
    "interviewer_id",
    "candidate_name",
    "candidate_email",
    "starts_at",
    "ends_at",
    "candidate_timezone",
  ]),
  src("meetings", ["title", "created_by"]),
  src("meeting_date_options", ["meeting_id", "starts_at"]),
  src("meeting_rsvps", ["meeting_id", "date_option_id", "user_id"]),
  src("scholarships", ["user_id", "promo_code", "discount_amount", "year"]),
  src("playa_resources", ["title", "category"]),
  src("sap_allocations", []),
  src("sap_assignments", ["user_id"]),
  src("sap_day_allocations", ["access_date"]),
  src("bike_types", ["name"]),
  src("bike_inventory", ["bike_id", "type_id"]),
  src("bike_rentals", ["member_id", "type_id"]),
  src("email_broadcasts", ["subject", "body", "year"]),
  src("email_broadcast_recipients", ["broadcast_id", "user_id", "email"]),
  src("device_tokens", ["user_id", "token"]),
  src("dismissed_duplicates", ["profile_id_a", "profile_id_b"]),
  src("app_config", []),
  src("application_audit_logs", ["application_id", "action"]),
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
