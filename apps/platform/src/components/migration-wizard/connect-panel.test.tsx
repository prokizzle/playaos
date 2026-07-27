import type { ReactNode } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ConnectMigrationSourceAction } from "@/lib/migration-types";

import { ConnectPanel } from "./connect-panel";
import { MigrationWizardProvider } from "./wizard-context";

function renderPanel(connectAction: ConnectMigrationSourceAction) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MigrationWizardProvider>{children}</MigrationWizardProvider>
  );
  return render(<ConnectPanel connectAction={connectAction} />, { wrapper });
}

function fillAndConnect() {
  fireEvent.change(screen.getByLabelText("Project URL"), { target: { value: "https://source.supabase.co/" } });
  fireEvent.change(screen.getByLabelText("Service Role Key"), { target: { value: "secret-key" } });
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
}

describe("ConnectPanel", () => {
  it("renders the URL + service role key fields", () => {
    renderPanel(vi.fn());
    expect(screen.getByLabelText("Project URL")).toBeInTheDocument();
    expect(screen.getByLabelText("Service Role Key")).toHaveAttribute("type", "password");
  });

  it("calls the action with the inputs (orgId is bound server-side) and shows the row-count summary on success", async () => {
    const connectAction = vi.fn().mockResolvedValue({
      ok: true,
      connection: {
        sessionHandle: "handle",
        tables: [
          { name: "profiles", count: 1234 },
          { name: "applications", count: 56 },
        ],
        totalTableCount: 2,
        truncated: false,
      },
    });
    renderPanel(connectAction);

    fillAndConnect();

    expect(await screen.findByText("Source connected")).toBeInTheDocument();
    // No orgId in the payload — it is bound into the action server-side.
    expect(connectAction).toHaveBeenCalledWith({
      projectUrl: "https://source.supabase.co/",
      serviceRoleKey: "secret-key",
    });
    // Counts are rendered next to the table names; derive the separator so the
    // assertion is locale-agnostic (CI may run a non-en-US locale).
    expect(screen.getByText("profiles")).toBeInTheDocument();
    expect(screen.getByText(`${(1234).toLocaleString()} rows`)).toBeInTheDocument();
    // The form is replaced by the summary — no Connect button remains.
    expect(screen.queryByRole("button", { name: "Connect" })).not.toBeInTheDocument();
  });

  it("shows the error message on failure and keeps the form", async () => {
    const connectAction = vi.fn().mockResolvedValue({ ok: false, error: "The service role key was rejected." });
    renderPanel(connectAction);

    fillAndConnect();

    // Longer timeout: the alert renders after the async action resolves + a
    // re-render, which occasionally exceeds the 1s default under CI load
    // (this test was intermittently dropping PRs from the merge queue).
    expect(await screen.findByRole("alert", {}, { timeout: 5000 })).toHaveTextContent(
      "The service role key was rejected.",
    );
    // Wait for the transition to settle — the button label returns to "Connect"
    // after useTransition is no longer pending. Asserting the button name too
    // early catches the transient "Connecting…" label.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Connect" })).toBeInTheDocument();
    });
  });

  it("surfaces a fallback message (not a dead form) when the action rejects", async () => {
    const connectAction = vi.fn().mockRejectedValue(new Error("boom"));
    renderPanel(connectAction);

    fillAndConnect();

    expect(await screen.findByRole("alert", {}, { timeout: 5000 })).toHaveTextContent("Something went wrong");
    // Wait for the transition to settle — same as the sibling test above. On
    // reject, useTransition can still be pending when the alert renders, so the
    // button label is transiently "Connecting…"; asserting the "Connect" name
    // synchronously here flaked under CI load and intermittently dropped PRs
    // from the merge queue.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Connect" })).toBeInTheDocument();
    });
  });
});
