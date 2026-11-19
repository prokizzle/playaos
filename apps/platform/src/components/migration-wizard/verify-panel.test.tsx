import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { VerifyPanel } from "./verify-panel";
import type { ExecuteTable } from "./wizard-context";
import { useMigrationWizard } from "./wizard-context";

vi.mock("./wizard-context", () => ({
  useMigrationWizard: vi.fn(),
}));

const ORG = "Test Camp";

function mockExecute(tables: ExecuteTable[]) {
  vi.mocked(useMigrationWizard).mockReturnValue({
    execute: { status: "done" as const, tables },
    currentStep: 5,
    completed: new Set([0, 1, 2, 3, 4]),
    connection: { sessionHandle: "h", tables: [], totalTableCount: 1, truncated: false },
    sourceSchemas: null,
    mappingPlan: null,
    validation: null,
    isFirst: false,
    isLast: true,
    completeCurrent: vi.fn(),
    next: vi.fn(),
    back: vi.fn(),
    goToStep: vi.fn(),
    setConnection: vi.fn(),
    setSourceSchemas: vi.fn(),
    setMappingPlan: vi.fn(),
    setValidation: vi.fn(),
    applyExecuteEvent: vi.fn(),
  });
}

describe("VerifyPanel", () => {
  it("shows a placeholder when execute has no tables", () => {
    vi.mocked(useMigrationWizard).mockReturnValue({
      execute: null,
    } as unknown as ReturnType<typeof useMigrationWizard>);
    render(<VerifyPanel orgName={ORG} />);
    expect(screen.getByText("Complete the execute step first to see the verification summary.")).toBeDefined();
  });

  it("shows success banner when all tables imported without errors", () => {
    mockExecute([
      { targetTable: "profiles", sourceTable: "members", status: "done", read: 10, inserted: 9, skipped: 1 },
      { targetTable: "applications", sourceTable: "apps", status: "done", read: 5, inserted: 5, skipped: 0 },
    ]);
    render(<VerifyPanel orgName={ORG} />);
    expect(screen.getByText(/All 2 tables imported successfully/)).toBeDefined();
    expect(screen.getByText("9")).toBeDefined(); // inserted count for profiles
  });

  it("shows warning banner when some tables have errors", () => {
    mockExecute([
      { targetTable: "profiles", sourceTable: "members", status: "done", read: 10, inserted: 10, skipped: 0 },
      {
        targetTable: "payments",
        sourceTable: "payments",
        status: "error",
        read: 0,
        inserted: 0,
        skipped: 0,
        error: "FK failure",
      },
    ]);
    render(<VerifyPanel orgName={ORG} />);
    expect(screen.getByText(/1 tables imported/)).toBeDefined();
    expect(screen.getByText(/1 table with errors/)).toBeDefined();
  });

  it("shows error details when tables have error messages", () => {
    mockExecute([
      {
        targetTable: "payments",
        sourceTable: "payments",
        status: "error",
        read: 0,
        inserted: 0,
        skipped: 0,
        error: "timeout reading source",
      },
    ]);
    render(<VerifyPanel orgName={ORG} />);
    expect(screen.getByText(/timeout reading source/)).toBeDefined();
  });

  it("renders a download button", () => {
    mockExecute([
      { targetTable: "profiles", sourceTable: "members", status: "done", read: 1, inserted: 1, skipped: 0 },
    ]);
    render(<VerifyPanel orgName={ORG} />);
    expect(screen.getByText("Download Report")).toBeDefined();
  });

  it("shows table-level status badges", () => {
    mockExecute([
      { targetTable: "profiles", sourceTable: "members", status: "done", read: 1, inserted: 1, skipped: 0 },
      {
        targetTable: "payments",
        sourceTable: "payments",
        status: "error",
        read: 0,
        inserted: 0,
        skipped: 0,
        error: "fail",
      },
    ]);
    render(<VerifyPanel orgName={ORG} />);
    expect(screen.getAllByText("Done")).toHaveLength(1);
    expect(screen.getAllByText("Error")).toHaveLength(1);
  });

  // Copilot (#2512): success only when every table is done; an incomplete run gets its own banner.
  const incomplete: ExecuteTable = {
    targetTable: "fee_assignments",
    sourceTable: "fee_assignments",
    status: "incomplete",
    read: 4,
    inserted: 2,
    skipped: 2,
    incompleteReasons: ["held_year"],
    unfinished: ["2 fee_assignments row(s) for 2072 were not imported: camp years held the year."],
  };
  const done: ExecuteTable = {
    targetTable: "profiles",
    sourceTable: "members",
    status: "done",
    read: 1,
    inserted: 1,
    skipped: 0,
  };
  const failed: ExecuteTable = {
    targetTable: "payments",
    sourceTable: "payments",
    status: "error",
    read: 0,
    inserted: 0,
    skipped: 0,
    error: "fail",
  };

  it("shows the success banner only when every table is done", () => {
    mockExecute([done]);
    render(<VerifyPanel orgName={ORG} />);
    expect(screen.getByTestId("verify-banner-success")).toBeDefined();
    expect(screen.queryByTestId("verify-incomplete")).toBeNull();
  });

  it("shows a neutral banner naming the tables with work left, with their reasons and lines", () => {
    mockExecute([done, incomplete]);
    render(<VerifyPanel orgName={ORG} />);
    expect(screen.queryByTestId("verify-banner-success")).toBeNull();
    expect(screen.getByTestId("verify-banner-incomplete").textContent).toContain(
      '1 table has work left; "Re-run incomplete" on the Execute step picks it up.',
    );
    expect(screen.getAllByText("Incomplete")).toHaveLength(1);
    const detail = screen.getByTestId("verify-incomplete").textContent;
    expect(detail).toContain("fee_assignments (held year)");
    expect(detail).toContain("camp years held the year.");
  });

  it("warns on errors and still names the tables with work left", () => {
    mockExecute([done, incomplete, failed]);
    render(<VerifyPanel orgName={ORG} />);
    const banner = screen.getByTestId("verify-banner-error").textContent;
    expect(banner).toContain("1 table with errors.");
    expect(banner).toContain("1 table has work left");
    expect(screen.getAllByText("Done")).toHaveLength(1);
    expect(screen.getAllByText("Incomplete")).toHaveLength(1);
    expect(screen.getAllByText("Error")).toHaveLength(1);
  });
});
