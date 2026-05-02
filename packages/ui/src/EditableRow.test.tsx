import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { EditableRow, type EditableRowActions } from "./EditableRow";

function makeActions(overrides: Partial<EditableRowActions> = {}): EditableRowActions {
  return {
    update: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
    ...overrides,
  };
}

function Harness({ actions }: { actions: EditableRowActions }) {
  return (
    <table>
      <tbody>
        <EditableRow
          actions={actions}
          display={({ startEdit, deleteState }) => (
            <>
              <td>display</td>
              <td>
                <button type="button" onClick={startEdit}>
                  Edit
                </button>
                {/* `deleteState` is undefined when `actions.delete` is omitted —
                    the Harness gates the Delete button on its presence so each
                    test path matches the realistic consumer pattern. */}
                {deleteState && (
                  <button type="button" onClick={deleteState.run} disabled={deleteState.isPending}>
                    {deleteState.isPending ? "Deleting…" : "Delete"}
                  </button>
                )}
                {deleteState?.error && <p data-testid="delete-error">{deleteState.error}</p>}
              </td>
            </>
          )}
          edit={({ saveState, cancel }) => (
            <td colSpan={2}>
              <form onSubmit={saveState.onSubmit} data-testid="form">
                <input name="title" defaultValue="hello" aria-label="Title" />
                <button type="submit" disabled={saveState.isPending}>
                  {saveState.isPending ? "Saving…" : "Save"}
                </button>
                <button type="button" onClick={cancel}>
                  Cancel
                </button>
                {saveState.error && <p data-testid="save-error">{saveState.error}</p>}
              </form>
            </td>
          )}
        />
      </tbody>
    </table>
  );
}

describe("EditableRow (headless)", () => {
  it("renders display mode by default", () => {
    render(<Harness actions={makeActions()} />);
    expect(screen.getByText("display")).toBeInTheDocument();
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  });

  it("startEdit() switches to edit mode", () => {
    render(<Harness actions={makeActions()} />);
    fireEvent.click(screen.getByText("Edit"));
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
    expect(screen.queryByText("display")).not.toBeInTheDocument();
  });

  it("cancel() returns to display mode and clears save error", async () => {
    const actions = makeActions({ update: vi.fn().mockResolvedValue({ error: "Stale" }) });
    render(<Harness actions={actions} />);
    fireEvent.click(screen.getByText("Edit"));
    fireEvent.submit(screen.getByTestId("form"));
    await waitFor(() => expect(screen.getByTestId("save-error")).toHaveTextContent("Stale"));

    fireEvent.click(screen.getByText("Cancel"));
    expect(screen.getByText("display")).toBeInTheDocument();

    // Re-entering edit mode shows no stale error.
    fireEvent.click(screen.getByText("Edit"));
    expect(screen.queryByTestId("save-error")).not.toBeInTheDocument();
  });

  it("successful submit returns to display mode and calls actions.update with the FormData", async () => {
    const actions = makeActions();
    render(<Harness actions={actions} />);
    fireEvent.click(screen.getByText("Edit"));
    fireEvent.submit(screen.getByTestId("form"));

    await waitFor(() => expect(screen.getByText("display")).toBeInTheDocument());
    expect(actions.update).toHaveBeenCalledTimes(1);
    const formData = (actions.update as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0] as FormData;
    expect(formData.get("title")).toBe("hello");
  });

  it("error from update keeps edit mode open and exposes saveState.error", async () => {
    const actions = makeActions({ update: vi.fn().mockResolvedValue({ error: "Backend exploded" }) });
    render(<Harness actions={actions} />);
    fireEvent.click(screen.getByText("Edit"));
    fireEvent.submit(screen.getByTestId("form"));

    await waitFor(() => expect(screen.getByTestId("save-error")).toHaveTextContent("Backend exploded"));
    // Still in edit mode — the form should be visible.
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
  });

  it("delete pending state propagates through deleteState.isPending", async () => {
    // Hold the delete promise open so we can assert the in-flight state
    // before resolving. (`Promise.withResolvers` is Node 22+, but CI is
    // pinned to Node 20, so use the manual closure pattern.)
    let resolve!: (v: { error?: string }) => void;
    const promise = new Promise<{ error?: string }>((r) => {
      resolve = r;
    });
    const actions = makeActions({
      delete: vi.fn(() => promise),
    });
    render(<Harness actions={actions} />);

    fireEvent.click(screen.getByText("Delete"));
    // Pending — button text + disabled both flip via deleteState.isPending.
    expect(screen.getByText("Deleting…")).toBeInTheDocument();
    expect(screen.getByText("Deleting…")).toBeDisabled();

    resolve({});
    await waitFor(() => expect(screen.getByText("Delete")).toBeInTheDocument());
  });

  it("error from delete surfaces via deleteState.error and stays in display mode", async () => {
    const actions = makeActions({ delete: vi.fn().mockResolvedValue({ error: "Forbidden" }) });
    render(<Harness actions={actions} />);
    fireEvent.click(screen.getByText("Delete"));

    await waitFor(() => expect(screen.getByTestId("delete-error")).toHaveTextContent("Forbidden"));
    // Still in display mode — Edit button still visible.
    expect(screen.getByText("Edit")).toBeInTheDocument();
  });

  it("rejection from update surfaces as a save error and clears the saving state", async () => {
    // If `actions.update` rejects (network error, unhandled exception)
    // instead of resolving with `{ error }`, the molecule must still
    // clear `isSaving` so the Save button is usable again — otherwise
    // the row is permanently frozen.
    const actions = makeActions({ update: vi.fn().mockRejectedValue(new Error("Network down")) });
    render(<Harness actions={actions} />);
    fireEvent.click(screen.getByText("Edit"));
    fireEvent.submit(screen.getByTestId("form"));

    await waitFor(() => expect(screen.getByTestId("save-error")).toHaveTextContent("Network down"));
    // Save button is back to "Save" (not "Saving…") — pending cleared.
    expect(screen.getByText("Save")).toBeInTheDocument();
    expect(screen.getByText("Save")).not.toBeDisabled();
    // Still in edit mode so the user can retry.
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
  });

  it("rejection from delete surfaces as a delete error and clears the deleting state", async () => {
    const actions = makeActions({ delete: vi.fn().mockRejectedValue(new Error("Server hiccup")) });
    render(<Harness actions={actions} />);
    fireEvent.click(screen.getByText("Delete"));

    await waitFor(() => expect(screen.getByTestId("delete-error")).toHaveTextContent("Server hiccup"));
    // Delete button is back to "Delete" (not "Deleting…").
    expect(screen.getByText("Delete")).toBeInTheDocument();
    expect(screen.getByText("Delete")).not.toBeDisabled();
  });

  it("undefined return from delete is a no-op (cancel-confirm preserves prior error)", async () => {
    // Prior delete failed → stale error visible. User clicks Delete again
    // and dismisses confirm() (consumer wrapper returns undefined). The
    // molecule should leave deleteState.error alone — the prior failure
    // wasn't acted on.
    const del = vi
      .fn<() => Promise<{ error?: string } | undefined>>()
      .mockResolvedValueOnce({ error: "Forbidden" })
      .mockResolvedValueOnce(undefined);
    const actions: EditableRowActions = { update: vi.fn().mockResolvedValue({}), delete: del };
    render(<Harness actions={actions} />);

    fireEvent.click(screen.getByText("Delete"));
    await waitFor(() => expect(screen.getByTestId("delete-error")).toHaveTextContent("Forbidden"));

    fireEvent.click(screen.getByText("Delete"));
    // After the no-op completes, the prior error is still there.
    await waitFor(() => expect(del).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("delete-error")).toHaveTextContent("Forbidden");
  });

  it("undefined return from update is a no-op (preserves prior save error)", async () => {
    // Prior submit returned an error. User attempts again, but a
    // consumer-side guard short-circuits with undefined. The prior
    // saveState.error must stay visible so the user keeps context.
    const update = vi
      .fn<(fd: FormData) => Promise<{ error?: string } | undefined>>()
      .mockResolvedValueOnce({ error: "Invalid title" })
      .mockResolvedValueOnce(undefined);
    const actions: EditableRowActions = { update, delete: vi.fn().mockResolvedValue({}) };
    render(<Harness actions={actions} />);

    fireEvent.click(screen.getByText("Edit"));
    fireEvent.submit(screen.getByTestId("form"));
    await waitFor(() => expect(screen.getByTestId("save-error")).toHaveTextContent("Invalid title"));

    fireEvent.submit(screen.getByTestId("form"));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    // Still in edit mode, error preserved.
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
    expect(screen.getByTestId("save-error")).toHaveTextContent("Invalid title");
  });

  it("startEdit and cancel are no-ops while a save is pending", async () => {
    // Hold the save promise open so we can attempt a transition mid-flight.
    let resolve!: (v: { error?: string }) => void;
    const promise = new Promise<{ error?: string }>((r) => {
      resolve = r;
    });
    const actions: EditableRowActions = { update: vi.fn(() => promise), delete: vi.fn().mockResolvedValue({}) };
    render(<Harness actions={actions} />);

    fireEvent.click(screen.getByText("Edit"));
    fireEvent.submit(screen.getByTestId("form"));
    expect(screen.getByText("Saving…")).toBeInTheDocument();

    // Cancel during save should be a no-op — still in edit mode.
    fireEvent.click(screen.getByText("Cancel"));
    expect(screen.getByText("Saving…")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toBeInTheDocument();

    resolve({});
    await waitFor(() => expect(screen.getByText("display")).toBeInTheDocument());
  });

  it("omits `deleteState` when `actions.delete` is not provided", async () => {
    // Some rows (e.g. vendor payments) only support edit, not delete.
    // The molecule should pass `deleteState: undefined` so consumers
    // get a compile-time error if they accidentally wire a Delete button
    // to a missing handler. The Harness gates the Delete render on
    // `deleteState` truthiness, so omitting `actions.delete` should
    // remove the Delete button from the DOM.
    const update = vi.fn<(fd: FormData) => Promise<{ error?: string } | undefined>>().mockResolvedValue({});
    const actions: EditableRowActions = { update };
    render(<Harness actions={actions} />);

    expect(screen.getByText("display")).toBeInTheDocument();
    // No Delete button rendered because `deleteState` is undefined.
    expect(screen.queryByText("Delete")).not.toBeInTheDocument();
    expect(screen.queryByText("Deleting…")).not.toBeInTheDocument();

    // Edit/save still work normally.
    fireEvent.click(screen.getByText("Edit"));
    fireEvent.submit(screen.getByTestId("form"));
    await waitFor(() => expect(screen.getByText("display")).toBeInTheDocument());
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("clears stale delete error on mode transitions (startEdit / cancel / successful save)", async () => {
    // Sequence: failed delete (display mode shows error) → startEdit → save
    // successfully → return to display mode. The stale delete error must
    // NOT resurface — it would confuse the user since the most recent op
    // succeeded.
    const update = vi.fn().mockResolvedValue({});
    const del = vi.fn().mockResolvedValueOnce({ error: "Forbidden" }).mockResolvedValue({});
    const actions: EditableRowActions = { update, delete: del };
    render(<Harness actions={actions} />);

    fireEvent.click(screen.getByText("Delete"));
    await waitFor(() => expect(screen.getByTestId("delete-error")).toHaveTextContent("Forbidden"));

    // startEdit clears the stale delete error.
    fireEvent.click(screen.getByText("Edit"));
    expect(screen.queryByTestId("delete-error")).not.toBeInTheDocument();

    // After a successful save, returning to display mode shouldn't bring
    // the old delete error back.
    fireEvent.submit(screen.getByTestId("form"));
    await waitFor(() => expect(screen.getByText("display")).toBeInTheDocument());
    expect(screen.queryByTestId("delete-error")).not.toBeInTheDocument();
  });
});
