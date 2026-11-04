// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import { act, cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { load, loadQueue, mutate, annotate, refresh } = vi.hoisted(() => ({
  load: vi.fn(),
  loadQueue: vi.fn(),
  mutate: vi.fn(),
  annotate: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("./actions", () => ({
  loadApplicationRecord: load,
  loadApplicationQueue: loadQueue,
  runApplicationWorkflow: mutate,
}));
vi.mock("./annotation-actions", () => ({ saveApplicationAnnotation: annotate }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
import { ApplicationRecord } from "./_components/ApplicationRecord";
import { ApplicationTable } from "./application-table";
const id = "11111111-1111-4111-8111-111111111111";
const snapshot = {
  application: {
    id,
    userId: "applicant",
    orgId: "camp",
    year: 2031,
    status: "pending",
    createdAt: null,
    updatedAt: null,
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.test",
    phone: null,
    birthday: null,
    referrer: null,
    socials: null,
    interviewerNotes: [],
    interviewRedFlags: [],
    tags: [],
    referredByUserId: null,
    assignedInterviewerId: null,
    reviewedAt: null,
    workflowCapabilities: {
      transitions: [{ to: "approved" as const, enabled: true }],
      invite: { enabled: true },
      interviewNote: { enabled: true },
      annotations: { notes: true, tags: true, scores: true },
    },
  },
  annotations: { notes: [], tags: [], scores: [] },
  activity: [],
};
beforeEach(() => {
  for (const mock of [load, loadQueue, mutate, annotate, refresh]) mock.mockReset();
  load.mockResolvedValue({ ok: true, value: snapshot });
  mutate.mockResolvedValue({ ok: true, value: undefined });
  annotate.mockResolvedValue({ ok: true });
});
afterEach(async () => {
  await act(async () => {
    cleanup();
    await nextSchedulerTurn();
  });
});
it("shares pending and canonical-read failure locks between application triage and annotations", async () => {
  let acknowledge: ((value: { ok: true }) => void) | undefined;
  mutate.mockImplementation(
    () =>
      new Promise((resolve) => {
        acknowledge = resolve;
      }),
  );
  load.mockResolvedValue({ ok: false, error: "Canonical read unavailable" });
  const { rerender } = render(
    <ApplicationRecord initial={snapshot} profileId="admin-profile" ownerKey="camp:admin:2031" />,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Internal note" }), {
    target: { value: "Retained annotation draft" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send Interview Invite" }));
  await waitFor(() => expect(mutate).toHaveBeenCalledOnce());
  const notePanel = screen.getByRole("tabpanel");
  const addNote = within(notePanel).getByRole("button", { name: "Add Note" }) as HTMLButtonElement;
  expect(addNote.matches(":disabled")).toBe(true);
  fireEvent.click(addNote);
  expect(annotate).not.toHaveBeenCalled();
  rerender(<ApplicationRecord initial={{ ...snapshot }} profileId="admin-profile" ownerKey="camp:admin:2031" />);
  await act(async () => {
    acknowledge?.({ ok: true });
  });
  await waitFor(() => expect(screen.getByText(/Changes saved, but refresh failed/)).toBeTruthy());
  const approve = screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement;
  expect(approve.disabled).toBe(true);
  expect(addNote.matches(":disabled")).toBe(true);
  rerender(<ApplicationRecord initial={{ ...snapshot }} profileId="admin-profile" ownerKey="camp:admin:2031" />);
  expect((screen.getByRole("textbox", { name: "Internal note" }) as HTMLTextAreaElement).value).toBe(
    "Retained annotation draft",
  );
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.click(approve);
  expect(mutate).toHaveBeenCalledOnce();
  load.mockResolvedValue({ ok: true, value: snapshot });
  // Same retry race as the queue test below: drain the async transition inside act.
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry refresh" }));
  });
  expect(approve.disabled).toBe(false);
  expect(mutate).toHaveBeenCalledOnce();
  expect(annotate).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});
it("locks triage during an annotation write and refreshes canonical data without repeating it", async () => {
  let save: ((value: { ok: true }) => void) | undefined;
  annotate.mockImplementation(
    () =>
      new Promise((resolve) => {
        save = resolve;
      }),
  );
  render(<ApplicationRecord initial={snapshot} profileId="admin-profile" ownerKey="camp:admin:2031" />);
  fireEvent.change(screen.getByRole("textbox", { name: "Internal note" }), { target: { value: "Internal context" } });
  fireEvent.click(within(screen.getByRole("tabpanel")).getByRole("button", { name: "Add Note" }));
  await waitFor(() => expect(annotate).toHaveBeenCalledWith(id, "notes", "Internal context"));
  const approve = screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement;
  expect(approve.disabled).toBe(true);
  fireEvent.click(approve);
  expect(mutate).not.toHaveBeenCalled();
  await act(async () => {
    save?.({ ok: true });
  });
  await waitFor(() => expect(load).toHaveBeenCalledWith(id));
  await waitFor(() => expect(approve.disabled).toBe(false));
  expect(annotate).toHaveBeenCalledOnce();
  expect(refresh).not.toHaveBeenCalled();
});

it("keeps queue write receipts local through an outage and retries current filters without SSR or replay", async () => {
  loadQueue.mockResolvedValue({ ok: false, error: "Queue unavailable" });
  const { rerender } = render(
    <ApplicationTable applications={[snapshot.application]} filters={{ status: "pending" }} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Send Interview Invite" }));
  await waitFor(() => expect(screen.getByText(/Changes saved, but refresh failed/)).toBeTruthy());
  rerender(<ApplicationTable applications={[snapshot.application]} filters={{ status: "pending", q: "Ada" }} />);
  const approve = screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement;
  expect(approve.disabled).toBe(true);
  fireEvent.click(approve);
  expect(mutate).toHaveBeenCalledOnce();
  expect(refresh).not.toHaveBeenCalled();
  loadQueue.mockResolvedValue({ ok: true, value: [snapshot.application] });
  // Drain the retry's async transition inside act. Outside act, React's scheduler renders it
  // time-sliced, which exceeded waitFor's 1000 ms on a loaded CI runner (playa-y3m0q).
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Retry refresh" }));
  });
  expect(approve.disabled).toBe(false);
  expect(loadQueue).toHaveBeenLastCalledWith({ status: "pending", q: "Ada" });
  expect(mutate).toHaveBeenCalledOnce();
  expect(refresh).not.toHaveBeenCalled();
});
