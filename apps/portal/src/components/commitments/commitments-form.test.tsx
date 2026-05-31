// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { type CommitmentDef, CommitmentsForm } from "./commitments-form";

const INT_DEF: CommitmentDef = {
  id: "shifts",
  name: "shifts_pledged",
  displayName: "Shifts Pledged",
  description: "How many shifts you'll work",
  dataType: "integer",
  minValue: 0,
  maxValue: 10,
};

const BOOL_DEF: CommitmentDef = {
  id: "is_local",
  name: "is_local",
  displayName: "Local resident",
  description: null,
  dataType: "boolean",
  minValue: null,
  maxValue: null,
};

describe("CommitmentsForm", () => {
  it("renders one field per commitment with displayName + description", () => {
    render(
      <CommitmentsForm
        commitments={[INT_DEF, BOOL_DEF]}
        initialValues={{}}
        saveAction={vi.fn().mockResolvedValue({ success: true })}
      />,
    );

    expect(screen.getByLabelText(/Shifts Pledged/)).toBeDefined();
    expect(screen.getByLabelText(/Local resident/)).toBeDefined();
    expect(screen.getByText("How many shifts you'll work")).toBeDefined();
  });

  it("integer input wires min/max attributes from the def", () => {
    render(
      <CommitmentsForm
        commitments={[INT_DEF]}
        initialValues={{ shifts: 3 }}
        saveAction={vi.fn().mockResolvedValue({ success: true })}
      />,
    );

    const input = screen.getByLabelText(/Shifts Pledged/) as HTMLInputElement;
    expect(input.type).toBe("number");
    expect(input.min).toBe("0");
    expect(input.max).toBe("10");
    expect(input.value).toBe("3");
  });

  it("boolean checkbox toggles state", () => {
    render(
      <CommitmentsForm
        commitments={[BOOL_DEF]}
        initialValues={{ is_local: false }}
        saveAction={vi.fn().mockResolvedValue({ success: true })}
      />,
    );

    const checkbox = screen.getByLabelText(/Local resident/) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
  });

  it("submitting calls saveAction with a full snapshot of values", async () => {
    const saveAction = vi.fn().mockResolvedValue({ success: true });
    render(
      <CommitmentsForm
        commitments={[INT_DEF, BOOL_DEF]}
        initialValues={{ shifts: 3, is_local: false }}
        saveAction={saveAction}
      />,
    );

    const input = screen.getByLabelText(/Shifts Pledged/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "5" } });
    const checkbox = screen.getByLabelText(/Local resident/) as HTMLInputElement;
    fireEvent.click(checkbox);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Save/i }));
    });

    await waitFor(() => {
      expect(saveAction).toHaveBeenCalledWith({ shifts: 5, is_local: true });
    });
  });

  it("renders inline error when saveAction returns failure", async () => {
    const saveAction = vi.fn().mockResolvedValue({ success: false, error: "boom" });
    render(<CommitmentsForm commitments={[INT_DEF]} initialValues={{ shifts: 3 }} saveAction={saveAction} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Save/i }));
    });

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("boom");
    });
  });

  it("rejects integer below min locally without calling saveAction", async () => {
    const saveAction = vi.fn().mockResolvedValue({ success: true });
    const { container } = render(
      <CommitmentsForm
        commitments={[{ ...INT_DEF, minValue: 5 }]}
        initialValues={{ shifts: 5 }}
        saveAction={saveAction}
      />,
    );

    const input = screen.getByLabelText(/Shifts Pledged/) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: "1" } });
    });

    const form = container.querySelector("form");
    if (!form) throw new Error("form not found");
    await act(async () => {
      fireEvent.submit(form);
    });

    expect(saveAction).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(">= 5");
    });
  });

  it("rejects integer above max locally without calling saveAction", async () => {
    const saveAction = vi.fn().mockResolvedValue({ success: true });
    const { container } = render(
      <CommitmentsForm commitments={[INT_DEF]} initialValues={{ shifts: 3 }} saveAction={saveAction} />,
    );

    const input = screen.getByLabelText(/Shifts Pledged/) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: "99" } });
    });

    const form = container.querySelector("form");
    if (!form) throw new Error("form not found");
    await act(async () => {
      fireEvent.submit(form);
    });

    expect(saveAction).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("<= 10");
    });
  });

  it("calls onSaved after a successful save", async () => {
    const onSaved = vi.fn();
    render(
      <CommitmentsForm
        commitments={[INT_DEF]}
        initialValues={{ shifts: 3 }}
        saveAction={vi.fn().mockResolvedValue({ success: true })}
        onSaved={onSaved}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Save/i }));
    });

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledTimes(1);
    });
  });

  it("shows pending state while saveAction is in-flight", async () => {
    let resolveSave: ((value: { success: boolean }) => void) | undefined;
    const saveAction = vi.fn(
      () =>
        new Promise<{ success: boolean }>((resolve) => {
          resolveSave = resolve;
        }),
    );

    render(<CommitmentsForm commitments={[INT_DEF]} initialValues={{ shifts: 3 }} saveAction={saveAction} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Save/i }));
    });

    const button = screen.getByRole("button", { name: /Saving/i }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    await act(async () => {
      resolveSave?.({ success: true });
    });
  });

  it("fires onSavingChange(true) on submit and onSavingChange(false) after the save resolves", async () => {
    const onSavingChange = vi.fn();
    let resolveSave: ((value: { success: boolean }) => void) | undefined;
    const saveAction = vi.fn(
      () =>
        new Promise<{ success: boolean }>((resolve) => {
          resolveSave = resolve;
        }),
    );

    render(
      <CommitmentsForm
        commitments={[INT_DEF]}
        initialValues={{ shifts: 3 }}
        saveAction={saveAction}
        onSavingChange={onSavingChange}
      />,
    );

    // Initial mount fires `false` once via the useEffect.
    expect(onSavingChange).toHaveBeenCalledWith(false);
    onSavingChange.mockClear();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Save/i }));
    });

    expect(onSavingChange).toHaveBeenCalledWith(true);

    await act(async () => {
      resolveSave?.({ success: true });
    });

    expect(onSavingChange).toHaveBeenLastCalledWith(false);
  });

  it("inline variant does not wrap the form in a Card title", () => {
    render(
      <CommitmentsForm
        commitments={[INT_DEF]}
        initialValues={{ shifts: 3 }}
        saveAction={vi.fn().mockResolvedValue({ success: true })}
        variant="inline"
      />,
    );

    expect(screen.queryByText("Commitments")).toBeNull();
  });

  it("card variant renders the Commitments heading", () => {
    render(
      <CommitmentsForm
        commitments={[INT_DEF]}
        initialValues={{ shifts: 3 }}
        saveAction={vi.fn().mockResolvedValue({ success: true })}
        variant="card"
      />,
    );

    expect(screen.getByText("Commitments")).toBeDefined();
  });
});
