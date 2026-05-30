// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import type { TierEligibilityRule } from "@playa-os/portal-data/contracts/tier-eligibility-rule";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RuleBuilder } from "./rule-builder";

const profileFields = [
  {
    field: "transportMode",
    label: "Transport mode",
    type: "enum" as const,
    enumValues: [
      { value: "burner_air", label: "Burner Air" },
      { value: "rv", label: "RV" },
    ],
  },
  {
    field: "isVeteran",
    label: "Is veteran",
    type: "boolean" as const,
  },
];

const commitments = [
  { id: "c-int", name: "shifts_pledged", displayName: "Shifts Pledged", dataType: "integer" as const, isActive: true },
  { id: "c-bool", name: "early_arrival", displayName: "Early Arrival", dataType: "boolean" as const, isActive: true },
  {
    id: "c-inactive",
    name: "retired_pledge",
    displayName: "Retired Pledge",
    dataType: "integer" as const,
    isActive: false,
  },
];

const addOns = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "rv_30",
    displayName: "RV 30A",
    isActive: true,
    countsForTierEligibility: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "rv_50",
    displayName: "RV 50A",
    isActive: true,
    countsForTierEligibility: true,
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    name: "merch",
    displayName: "Merch",
    isActive: true,
    countsForTierEligibility: false,
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    name: "retired_addon",
    displayName: "Retired Add-on",
    isActive: false,
    countsForTierEligibility: true,
  },
];

function renderBuilder(overrides: Partial<React.ComponentProps<typeof RuleBuilder>> = {}) {
  const saveAction = vi.fn().mockResolvedValue({ success: true });
  const utils = render(
    <RuleBuilder
      tierId="tier-1"
      initialRules={[]}
      profileFields={profileFields}
      commitments={commitments}
      addOns={addOns}
      saveAction={saveAction}
      {...overrides}
    />,
  );
  return { ...utils, saveAction };
}

describe("RuleBuilder", () => {
  it("renders existing rules with human-readable summary", () => {
    const initial: TierEligibilityRule[] = [
      { source: "profile", field: "transportMode", op: "eq", value: "burner_air" },
      { source: "commitment", field: "shifts_pledged", op: ">=", value: 2 },
      { source: "add_on", op: "purchased", addOnId: addOns[0].id },
    ];
    renderBuilder({ initialRules: initial });

    const rows = screen.getAllByTestId("rule-row");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent(/Transport mode\s+eq\s+Burner Air/);
    expect(rows[1]).toHaveTextContent(/Shifts Pledged\s+>=\s+2/);
    expect(rows[2]).toHaveTextContent(/RV 30A\s+purchased/);
  });

  it("switches source and shows the appropriate fields", () => {
    renderBuilder();
    const sourceSelect = screen.getByLabelText("Source") as HTMLSelectElement;

    // profile is the default
    expect(screen.getByLabelText("Field")).toBeInTheDocument();

    fireEvent.change(sourceSelect, { target: { value: "commitment" } });
    expect(screen.getByLabelText("Commitment")).toBeInTheDocument();

    fireEvent.change(sourceSelect, { target: { value: "add_on" } });
    expect(screen.getByLabelText("Operator")).toBeInTheDocument();
  });

  it("disables >= and <= operators for boolean commitments", () => {
    renderBuilder();
    fireEvent.change(screen.getByLabelText("Source"), { target: { value: "commitment" } });
    fireEvent.change(screen.getByLabelText("Commitment"), { target: { value: "early_arrival" } });

    const opSelect = screen.getByLabelText("Operator") as HTMLSelectElement;
    const gte = within(opSelect).getByRole("option", { name: />=/ }) as HTMLOptionElement;
    const lte = within(opSelect).getByRole("option", { name: /<=/ }) as HTMLOptionElement;
    expect(gte.disabled).toBe(true);
    expect(lte.disabled).toBe(true);

    const eq = within(opSelect).getByRole("option", { name: "eq" }) as HTMLOptionElement;
    expect(eq.disabled).toBe(false);
  });

  it("does not disable >= and <= operators for integer commitments", () => {
    renderBuilder();
    fireEvent.change(screen.getByLabelText("Source"), { target: { value: "commitment" } });
    fireEvent.change(screen.getByLabelText("Commitment"), { target: { value: "shifts_pledged" } });

    const opSelect = screen.getByLabelText("Operator") as HTMLSelectElement;
    const gte = within(opSelect).getByRole("option", { name: />=/ }) as HTMLOptionElement;
    expect(gte.disabled).toBe(false);
  });

  it("adds a profile-eq rule and removes it via the remove button", () => {
    renderBuilder();
    fireEvent.change(screen.getByLabelText("Field"), { target: { value: "transportMode" } });
    fireEvent.change(screen.getByLabelText("Operator"), { target: { value: "eq" } });
    fireEvent.change(screen.getByLabelText("Value"), { target: { value: "burner_air" } });
    fireEvent.click(screen.getByRole("button", { name: "Add rule" }));

    expect(screen.getAllByTestId("rule-row")).toHaveLength(1);
    expect(screen.getByTestId("rule-row")).toHaveTextContent(/Transport mode\s+eq\s+Burner Air/);

    fireEvent.click(screen.getByRole("button", { name: "Remove rule 1" }));
    expect(screen.queryAllByTestId("rule-row")).toHaveLength(0);
  });

  it("swaps single → multi-select when op becomes any_purchased for add-on source", () => {
    renderBuilder();
    fireEvent.change(screen.getByLabelText("Source"), { target: { value: "add_on" } });
    fireEvent.change(screen.getByLabelText("Operator"), { target: { value: "purchased" } });
    expect(screen.getByLabelText("Add-on")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Operator"), { target: { value: "any_purchased" } });
    expect(screen.getByLabelText(/Add-ons \(multi-select\)/)).toBeInTheDocument();
  });

  it("invokes saveAction with JSON-serialized rules", async () => {
    const initial: TierEligibilityRule[] = [
      { source: "profile", field: "transportMode", op: "eq", value: "burner_air" },
    ];
    const { saveAction } = renderBuilder({ initialRules: initial });

    fireEvent.click(screen.getByRole("button", { name: /Save rules/ }));

    // Wait for the transition to flush
    await screen.findByText("Saved.");

    expect(saveAction).toHaveBeenCalledTimes(1);
    const arg = saveAction.mock.calls[0][0];
    expect(JSON.parse(arg)).toEqual(initial);
  });

  it("renders save error message from the action", async () => {
    const saveAction = vi.fn().mockResolvedValue({ success: false, error: "Reference missing." });
    renderBuilder({ saveAction });

    fireEvent.click(screen.getByRole("button", { name: /Save rules/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Reference missing.");
  });

  it("shows inline error when add-rule draft is incomplete", () => {
    renderBuilder();
    fireEvent.click(screen.getByRole("button", { name: "Add rule" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Select a field/);
  });

  it("hides inactive commitments from the Add rule commitment picker but renders inactive defs in summaries", () => {
    const initial: TierEligibilityRule[] = [{ source: "commitment", field: "retired_pledge", op: ">=", value: 1 }];
    renderBuilder({ initialRules: initial });

    // Existing rule referencing an inactive commitment still resolves to its displayName
    expect(screen.getByTestId("rule-row")).toHaveTextContent(/Retired Pledge\s+>=\s+1/);

    // But the "Add rule" picker omits the inactive def
    fireEvent.change(screen.getByLabelText("Source"), { target: { value: "commitment" } });
    const picker = screen.getByLabelText("Commitment") as HTMLSelectElement;
    const optionNames = within(picker)
      .getAllByRole("option")
      .map((o) => o.textContent ?? "");
    expect(optionNames).toContain("Shifts Pledged");
    expect(optionNames).toContain("Early Arrival");
    expect(optionNames).not.toContain("Retired Pledge");
  });

  it("filters the add-on picker to active + counts_for_tier_eligibility add-ons", () => {
    renderBuilder();
    fireEvent.change(screen.getByLabelText("Source"), { target: { value: "add_on" } });
    fireEvent.change(screen.getByLabelText("Operator"), { target: { value: "purchased" } });

    const picker = screen.getByLabelText("Add-on") as HTMLSelectElement;
    const optionNames = within(picker)
      .getAllByRole("option")
      .map((o) => o.textContent ?? "");
    expect(optionNames).toContain("RV 30A");
    expect(optionNames).toContain("RV 50A");
    expect(optionNames).not.toContain("Merch"); // counts_for_tier_eligibility=false
    expect(optionNames).not.toContain("Retired Add-on"); // inactive
  });

  it("renders displayName for an existing rule that references an inactive add-on", () => {
    const initial: TierEligibilityRule[] = [
      { source: "add_on", op: "purchased", addOnId: "44444444-4444-4444-8444-444444444444" },
    ];
    renderBuilder({ initialRules: initial });

    expect(screen.getByTestId("rule-row")).toHaveTextContent(/Retired Add-on\s+purchased/);
  });

  it("restricts operators to eq/neq for boolean profile fields and accepts a boolean value", () => {
    renderBuilder();
    fireEvent.change(screen.getByLabelText("Field"), { target: { value: "isVeteran" } });

    const opSelect = screen.getByLabelText("Operator") as HTMLSelectElement;
    const opNames = within(opSelect)
      .getAllByRole("option")
      .map((o) => (o as HTMLOptionElement).value);
    expect(opNames).toEqual(expect.arrayContaining(["eq", "neq"]));
    expect(opNames).not.toContain("in");
    expect(opNames).not.toContain("not_in");

    fireEvent.change(opSelect, { target: { value: "eq" } });
    fireEvent.change(screen.getByLabelText("Value"), { target: { value: "true" } });
    fireEvent.click(screen.getByRole("button", { name: "Add rule" }));

    expect(screen.getByTestId("rule-row")).toHaveTextContent(/Is veteran\s+eq\s+true/);
  });
});
