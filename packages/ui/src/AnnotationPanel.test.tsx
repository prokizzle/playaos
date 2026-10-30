import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { AnnotationPanel } from "./AnnotationPanel";

const callbacks = () => ({
  onAddNote: vi.fn().mockResolvedValue({ ok: true }),
  onSetTags: vi.fn().mockResolvedValue({ ok: true }),
  onSetScore: vi.fn().mockResolvedValue({ ok: true }),
});
it("links capability-driven tabs and panels with roving keyboard focus", () => {
  render(<AnnotationPanel applicationId="one" {...callbacks()} enabledTabs={["notes", "score"]} />);
  expect(screen.queryByRole("tab", { name: "Tags" })).toBeNull();
  const notes = screen.getByRole("tab", { name: "Notes" }),
    score = screen.getByRole("tab", { name: "Score" });
  notes.focus();
  fireEvent.keyDown(notes, { key: "ArrowRight" });
  expect(score).toHaveFocus();
  expect(score).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", score.id);
  expect(screen.getByRole("tabpanel").id).toBe(score.getAttribute("aria-controls"));
  fireEvent.keyDown(score, { key: "Home" });
  expect(notes).toHaveFocus();
  fireEvent.keyDown(notes, { key: "End" });
  expect(score).toHaveFocus();
  fireEvent.keyDown(score, { key: "ArrowRight" });
  expect(notes).toHaveFocus();
});
it("scopes writes and disables all tabs and fields while one annotation saves", async () => {
  let resolve: (result: { ok: true }) => void = () => undefined;
  const onAddNote = vi.fn(
    (_payload: FormData) =>
      new Promise<{ ok: true }>((done) => {
        resolve = done;
      }),
  );
  render(<AnnotationPanel applicationId="application-a" {...callbacks()} onAddNote={onAddNote} />);
  fireEvent.change(screen.getByLabelText("Add Note"), { target: { value: "A note" } });
  fireEvent.click(screen.getByRole("button", { name: "Add Note" }));
  await waitFor(() => expect(onAddNote).toHaveBeenCalledOnce());
  expect(onAddNote.mock.calls[0]?.[0].get("id")).toBe("application-a");
  expect(screen.getByRole("tab", { name: "Tags" })).toBeDisabled();
  expect(screen.getByLabelText("Add Note")).toBeDisabled();
  await act(async () => resolve({ ok: true }));
  expect(screen.getByRole("tab", { name: "Tags" })).toBeEnabled();
});
it("replaces drafts and error state when the application identity changes", async () => {
  const actions = callbacks();
  actions.onAddNote.mockResolvedValue({ ok: false, error: "Rejected" });
  const { rerender } = render(<AnnotationPanel applicationId="one" {...actions} />);
  fireEvent.change(screen.getByLabelText("Add Note"), { target: { value: "Private draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Add Note" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Rejected");
  const payload = actions.onAddNote.mock.calls[0]?.[0] as FormData;
  expect(payload.get("id")).toBe("one");
  expect(payload.get("applicationId")).toBe("one");
  rerender(<AnnotationPanel applicationId="two" {...actions} />);
  expect(screen.getByLabelText("Add Note")).toHaveValue("");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("finishes an annotation action without optimistic updates outside its action scope", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    render(<AnnotationPanel applicationId="one" {...callbacks()} />);
    fireEvent.change(screen.getByLabelText("Add Note"), { target: { value: "Note" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Note" }));
    await waitFor(() => expect(screen.getByLabelText("Add Note")).toHaveValue(""));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Tags" })).toBeEnabled());
    expect(errors.mock.calls.flat().map(String).join(" ")).not.toMatch(
      /optimistic state update.*outside|outside.*transition or action/i,
    );
  } finally {
    errors.mockRestore();
  }
});
