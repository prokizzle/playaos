// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../actions", () => ({ sendAnnouncement: send }));
import { AnnounceForm } from "./AnnounceForm";
afterEach(async () => {
  await act(async () => {
    cleanup();
    await nextSchedulerTurn();
  });
});
it("replaces a partially delivered form with a receipt instead of offering a blind resend", async () => {
  send.mockReset().mockResolvedValue({ status: "partial", sent: 1, total: 2 });
  const { container } = render(<AnnounceForm />);
  fireEvent.change(screen.getByRole("textbox", { name: "Subject" }), { target: { value: "News" } });
  fireEvent.change(screen.getByRole("textbox", { name: /message|body/i }), { target: { value: "Message" } });
  await act(async () => {
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);
  });
  await screen.findByRole("heading", { name: "Delivery incomplete" });
  expect(screen.getByText(/1 of 2 recipients sent/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Send announcement" })).toBeNull();

  expect(screen.getByRole("button", { name: "Compose a new announcement" }).getAttribute("type")).toBe("button");
  expect(send).toHaveBeenCalledTimes(1);
});

it("shows a review-required receipt after an ambiguous delivery outcome", async () => {
  send.mockReset().mockResolvedValue({ status: "unconfirmed" });
  const { container } = render(<AnnounceForm />);
  fireEvent.change(screen.getByRole("textbox", { name: "Subject" }), { target: { value: "News" } });
  fireEvent.change(screen.getByRole("textbox", { name: /message|body/i }), { target: { value: "Message" } });
  await act(async () => {
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);
  });
  await screen.findByRole("heading", { name: "Delivery could not be confirmed" });
  expect(screen.queryByRole("button", { name: "Send announcement" })).toBeNull();
  expect(screen.getByText(/Verify delivery with your camp organizers/)).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([
  {
    result: {
      status: "success",
      sent: 1,
      dryRun: false,
      recipients: [{ name: "Member", email: "member@example.test" }],
    },
    heading: /Sent to 1 recipient/,
  },
  { result: { status: "partial", sent: 1, total: 2 }, heading: /Delivery incomplete/ },
  { result: { status: "unconfirmed" }, heading: /Delivery could not be confirmed/ },
  {
    result: {
      status: "success",
      sent: 0,
      dryRun: true,
      recipients: [{ name: "Member", email: "member@example.test" }],
    },
    heading: /Dry run: 1 recipient/,
  },
])("preserves the $result.status receipt across an unrelated host render", async ({ result, heading }) => {
  send.mockReset().mockResolvedValue(result);
  const { container, rerender } = render(
    <div data-revision="1">
      <AnnounceForm />
    </div>,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Subject" }), { target: { value: "News" } });
  fireEvent.change(screen.getByRole("textbox", { name: /message|body/i }), { target: { value: "Message" } });
  await act(async () => {
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);
  });
  await screen.findByRole("heading", { name: heading });
  rerender(
    <div data-revision="2">
      <AnnounceForm />
    </div>,
  );
  expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
  expect(container.querySelector("form")).toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
});
