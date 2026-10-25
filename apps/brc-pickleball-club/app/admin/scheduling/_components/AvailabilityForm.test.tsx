// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AvailabilityForm } from "./AvailabilityForm";
const m = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("../actions", () => ({ saveAvailability: m.save }));
beforeEach(() => {
  m.save.mockReset();
  m.save.mockResolvedValue({ ok: true });
});
afterEach(cleanup);
it("shows the actual timezone and prevents editing a schedule the write contract cannot preserve", () => {
  render(
    <AvailabilityForm
      windows={[{ id: "window", dayOfWeek: 1, startTime: "09:00", endTime: "10:00", timezone: "Europe/London" }]}
    />,
  );
  expect(screen.getByText("Europe/London")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("read-only");
  const start = screen.getByLabelText("Start of window 1") as HTMLInputElement;
  expect(start.value).toBe("09:00");
  expect(start.disabled).toBe(true);
  const save = screen.getByRole("button", { name: "Save availability" }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect((screen.getByRole("button", { name: "+ Add window" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(save);
  expect(m.save).not.toHaveBeenCalled();
});
it("normalizes exact-minute database times to the supported HH:mm write format", async () => {
  render(
    <AvailabilityForm
      windows={[
        { id: "window", dayOfWeek: 3, startTime: "09:00:00", endTime: "10:15:00", timezone: "America/Los_Angeles" },
      ]}
    />,
  );
  expect(screen.getByText("America/Los_Angeles")).toBeTruthy();
  const form = screen.getByRole("button", { name: "Save availability" }).closest("form");
  if (!form) throw new Error("Availability form missing");
  fireEvent.submit(form);
  await waitFor(() => expect(m.save).toHaveBeenCalledOnce());
  const payload = m.save.mock.calls[0][1] as FormData;
  expect(payload.get("day-0")).toBe("3");
  expect(payload.get("start-0")).toBe("09:00");
  expect(payload.get("end-0")).toBe("10:15");
});

it("preserves nonzero canonical seconds visibly while disabling unsupported edits", () => {
  render(
    <AvailabilityForm
      windows={[
        { id: "window", dayOfWeek: 1, startTime: "09:00:30", endTime: "10:00:30", timezone: "America/Los_Angeles" },
      ]}
    />,
  );
  expect(screen.getByRole("status").textContent).toContain("seconds this editor cannot preserve");
  const start = screen.getByLabelText("Start of window 1") as HTMLInputElement;
  expect(start.value).toBe("09:00:30");
  expect(start.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Save availability" }));
  expect(m.save).not.toHaveBeenCalled();
});
