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
});
