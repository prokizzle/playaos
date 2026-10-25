// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { YearJoinedControl } from "./_components/YearJoinedControl";
import { loadMemberProfile, saveMemberYearJoined } from "../actions";

vi.mock("../actions", () => ({ loadMemberProfile: vi.fn(), saveMemberYearJoined: vi.fn() }));
beforeEach(() => vi.resetAllMocks());
afterEach(() => cleanup());
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
it("retains the pending draft and read-only reconciliation lock across same-owner parent updates", async () => {
  const write = deferred<Awaited<ReturnType<typeof saveMemberYearJoined>>>();
  vi.mocked(saveMemberYearJoined).mockReturnValue(write.promise);
  vi.mocked(loadMemberProfile).mockResolvedValue({ ok: false, reason: "Read unavailable" });
  const { rerender } = render(<YearJoinedControl initialYear={2026} subjectKey="camp:self" />);
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "2027" } });
  fireEvent.click(screen.getByRole("button", { name: "Save year joined" }));
  rerender(<YearJoinedControl initialYear={2025} subjectKey="camp:self" />);
  expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("2027");
  expect((screen.getByRole("spinbutton") as HTMLInputElement).disabled).toBe(true);
  await act(async () => write.resolve({ ok: true, value: undefined }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry loading year joined" })).toBeDefined());
  rerender(<YearJoinedControl initialYear={2024} subjectKey="camp:self" />);
  expect((screen.getByRole("button", { name: "Save year joined" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.submit(screen.getByRole("spinbutton").closest("form") as HTMLFormElement);
  expect(saveMemberYearJoined).toHaveBeenCalledOnce();
  expect(screen.queryByText("Year joined saved.")).toBeNull();
});
it("locks ambiguous write failures until a canonical read without claiming an acknowledged save", async () => {
  vi.mocked(saveMemberYearJoined).mockRejectedValue(new Error("Connection lost"));
  vi.mocked(loadMemberProfile).mockResolvedValue({ ok: true, value: { profile: { yearJoined: 2028 } } } as never);
  render(<YearJoinedControl initialYear={2026} subjectKey="camp:self" />);
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "2027" } });
  fireEvent.click(screen.getByRole("button", { name: "Save year joined" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Connection lost"));
  expect((screen.getByRole("button", { name: "Save year joined" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Retry loading year joined" }));
  await waitFor(() => expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("2028"));
  expect(saveMemberYearJoined).toHaveBeenCalledOnce();
  expect(screen.queryByText("Year joined saved.")).toBeNull();
});

it("recovers with the latest authoritative year when another tab changes an acknowledged save", async () => {
  vi.mocked(saveMemberYearJoined).mockResolvedValue({ ok: true, value: undefined });
  vi.mocked(loadMemberProfile).mockResolvedValue({ ok: true, value: { profile: { yearJoined: 2028 } } } as never);
  render(<YearJoinedControl initialYear={2026} subjectKey="camp:self" />);
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "2027" } });
  fireEvent.click(screen.getByRole("button", { name: "Save year joined" }));
  await waitFor(() => expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("2028"));
  expect((screen.getByRole("spinbutton") as HTMLInputElement).disabled).toBe(false);
  expect((screen.getByRole("button", { name: "Save year joined" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.queryByRole("button", { name: "Retry loading year joined" })).toBeNull();
  expect(screen.queryByText("Year joined saved.")).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("changed elsewhere");
  expect(saveMemberYearJoined).toHaveBeenCalledOnce();
});

it("removes saved confirmation as soon as a confirmed year is edited again", async () => {
  vi.mocked(saveMemberYearJoined).mockResolvedValue({ ok: true, value: undefined });
  vi.mocked(loadMemberProfile).mockResolvedValue({ ok: true, value: { profile: { yearJoined: 2027 } } } as never);
  render(<YearJoinedControl initialYear={2026} subjectKey="camp:self" />);
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "2027" } });
  fireEvent.click(screen.getByRole("button", { name: "Save year joined" }));
  await waitFor(() => expect(screen.getByText("Year joined saved.")).toBeDefined());
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "2029" } });
  expect(screen.queryByText("Year joined saved.")).toBeNull();
  expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("2029");
  expect(saveMemberYearJoined).toHaveBeenCalledOnce();
});
